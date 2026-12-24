package main

// detect.go - best-effort book boundaries for the scan preview.
//
// The scan screen feeds this a tiny grayscale copy of the camera frame: the
// book (spine or front/back cover) is the tall object held in front of the
// lens, so its sides form two long, coherent vertical edges of opposite sign
// (one side gets brighter, the other darker). Text and texture inside the book
// flip sign from row to row and cancel out, so summing the *signed* grey-level
// step per column keeps the book's outline and drops most of the noise. An edge also has to be present
// along a good part of the frame, which is what tells a book side from the
// short edges of furniture, keys or a pattern.
//
// Integer math only: src/engine/detect.ts mirrors this file function for
// function, and both sides are pinned by the same fixtures in engine/testdata.

// Rect is an axis-aligned region of an image, in pixels.
type Rect struct {
	X, Y, W, H int
}

const (
	// minFrame is the smallest frame side the detector looks at.
	minFrame = 16
	// minContrast is the weakest edge that still counts as a boundary, in
	// grey levels per pixel of edge length.
	minContrast = 4
	// edgeStep is the grey-level step a single pixel row needs to count as
	// part of an edge.
	edgeStep = 6
	// minCover is how much of an edge's length must actually show the step,
	// in percent: a book side runs along the whole spine, a key or a branch
	// only for a few pixels.
	minCover = 30
	// spineAspect is how much taller than wide a spine or portrait cover must
	// be before the horizontal edges are trusted, in percent.
	spineAspect = 120
	// pairReach is how far from the middle of the frame an edge may sit, in
	// percent of the frame: a spine sits in the narrow guide while a front/back
	// cover fills a much wider portrait frame, so the search has to reach both
	// outlines.
	pairReach = 46
	// centerSlack is how far the middle of the found box may sit from the
	// middle of the frame, in percent: the user aims at the guide.
	centerSlack = 25
	// minWidth and minHeight are the smallest box worth calling a book, in
	// percent of the frame.
	minWidth  = 10
	minHeight = 25
)

// edgeProfile is what one axis of a frame looks like: the signed grey-level
// step summed over the axis (positive where the image gets brighter) and how
// many rows (columns) actually show an edge at each position.
type edgeProfile struct {
	signed []int
	cover  []int
}

// DetectBook finds the most likely book in a grayscale frame, whether it is a
// narrow spine or a wider front/back cover. gray holds width*height pixels,
// row-major; the rect is in pixels and fits inside the frame. ok is false when
// the frame has no convincing edges.
func DetectBook(gray []byte, width, height int) (Rect, bool) {
	if width < minFrame || height < minFrame || len(gray) < width*height {
		return Rect{}, false
	}
	x0, x1, ok := strongestPair(columnProfile(gray, width, height), width/8, width*3/4, height, width*pairReach/100)
	if !ok {
		return Rect{}, false
	}
	// Top and bottom are only trusted when they make a spine-like shape:
	// a book running past the frame keeps the full height instead.
	y0, y1, ok := strongestPair(rowProfile(gray, width, height, x0, x1), height/5, height, x1-x0, 0)
	if !ok || (y1-y0)*100 < (x1-x0)*spineAspect {
		y0, y1 = 0, height
	}
	if !plausible(x0, x1, y0, y1, width, height) {
		return Rect{}, false
	}
	return Rect{X: x0, Y: y0, W: x1 - x0, H: y1 - y0}, true
}

// plausible rejects boxes that are too small or too far from the middle to be
// the book the user is aiming at; the guide frame sits in the middle, so a
// sliver in a corner is furniture or a pattern.
func plausible(x0, x1, y0, y1, width, height int) bool {
	if (x1-x0)*100 < width*minWidth || (y1-y0)*100 < height*minHeight {
		return false
	}
	if absInt(x0+x1-width)*100 > width*2*centerSlack {
		return false
	}
	return absInt(y0+y1-height)*100 <= height*2*centerSlack
}

// columnProfile sums the signed horizontal step of every column: a column
// where the image gets brighter to the right is positive, a column that turns
// darker is negative, a column of text or texture is near zero.
func columnProfile(gray []byte, width, height int) edgeProfile {
	signed := make([]int, width)
	cover := make([]int, width)
	for y := 1; y < height-1; y++ {
		row := gray[y*width : (y+1)*width]
		for x := 1; x < width-1; x++ {
			step := int(row[x+1]) - int(row[x-1])
			signed[x] += step
			if absInt(step) >= edgeStep {
				cover[x]++
			}
		}
	}
	return edgeProfile{signed: signed, cover: cover}
}

// rowProfile is columnProfile turned sideways, summed over the columns in
// [from, to) so the book's own width decides what the top and bottom look like.
func rowProfile(gray []byte, width, height, from, to int) edgeProfile {
	if from < 1 {
		from = 1
	}
	if to > width-1 {
		to = width - 1
	}
	signed := make([]int, height)
	cover := make([]int, height)
	for y := 1; y < height-1; y++ {
		above := gray[(y-1)*width : y*width]
		below := gray[(y+1)*width : (y+2)*width]
		sum := 0
		shown := 0
		for x := from; x < to; x++ {
			step := int(below[x]) - int(above[x])
			sum += step
			if absInt(step) >= edgeStep {
				shown++
			}
		}
		signed[y] = sum
		cover[y] = shown
	}
	return edgeProfile{signed: signed, cover: cover}
}

// strongestPair picks the two strongest entries of opposite sign that
// straddle the middle of the profile, at least minSpan and at most maxSpan
// apart and, when reach is positive, no further than reach from the middle.
// count is the number of pixels behind each entry: a pair fainter than
// minContrast per pixel, or one that only shows along a sliver of its length,
// is not a boundary.
func strongestPair(edges edgeProfile, minSpan, maxSpan, count, reach int) (start, end int, ok bool) {
	profile := edges.signed
	n := len(profile)
	center := n / 2
	if minSpan < 1 {
		minSpan = 1
	}
	if maxSpan > n-2 {
		maxSpan = n - 2
	}
	if maxSpan < minSpan {
		return 0, 0, false
	}
	lo, hi := 1, n-2
	if reach > 0 {
		lo = max(lo, center-reach)
		hi = min(hi, center+reach)
	}
	best := -1
	for a := lo; a < center; a++ {
		pa := profile[a]
		if pa == 0 {
			continue
		}
		for b := a + minSpan; b <= hi && b-a <= maxSpan; b++ {
			pb := profile[b]
			if b <= center || pb == 0 || sameSign(pa, pb) {
				continue
			}
			if score := pairScore(pa, pb); score > best {
				best, start, end = score, a, b
			}
		}
	}
	if best <= 0 {
		return 0, 0, false
	}
	weak := min(absInt(profile[start]), absInt(profile[end]))
	if weak < count*minContrast {
		return 0, 0, false
	}
	if min(edges.cover[start], edges.cover[end]) < count*minCover/100 {
		return 0, 0, false
	}
	return start, end, true
}

// pairScore favours two edges of similar strength: one strong edge paired
// with a faint one is usually a coincidence.
func pairScore(a, b int) int {
	a, b = absInt(a), absInt(b)
	if a > b {
		a, b = b, a
	}
	return 3*a + b
}

// sameSign tells whether two profile entries point the same way: a boundary
// has the image getting brighter on one side and darker on the other.
func sameSign(a, b int) bool {
	return (a < 0) == (b < 0)
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}
