package main

// textbox.go - turns a text-probability map into candidate text boxes.
//
// The ONNX text detector outputs one probability per pixel: how likely it is
// that the pixel belongs to text. Everything after that is plain integer
// logic: binarize, find connected regions, score them, and grow each tight
// glyph mask to the full stroke width (the "unclip" step PaddleOCR uses).
//
// Integer math only: src/engine/textbox.ts mirrors this file function for
// function, and both sides are pinned by the same fixtures.

// Box is a candidate text region in map pixels: the bounding box of one
// connected region, grown by the unclip ratio, and the mean probability of
// the region it came from (0..255).
type Box struct {
	X, Y, W, H int
	Score      int
}

const (
	// textThresh is the probability above which a pixel counts as text, in
	// 0..255 units (PaddleOCR binarizes at 0.3).
	textThresh = 77
	// boxThresh is the lowest mean probability worth returning (0.6): a
	// region this faint is a shadow or a texture, not a line of text.
	boxThresh = 153
	// minPixels drops specks: a 3x3 blob is noise, not text.
	minPixels = 9
	// unclip grows the tight mask to the full stroke: the detector fires on
	// the glyph cores, the box should cover the whole line. The padding is
	// area * unclipNum / (unclipDen * perimeter), i.e. 1.5 * area / perimeter,
	// the same offset PaddleOCR's DB postprocess uses.
	unclipNum = 3
	unclipDen = 4
)

// TextBoxes finds the connected text regions of a probability map. prob holds
// width*height values 0..255, row-major; the boxes are in map pixels, grown by
// the unclip ratio, sorted by score (best first, then top to bottom, left to
// right), and dropped when they are too faint or too small.
func TextBoxes(prob []byte, width, height int) []Box {
	if width < 1 || height < 1 || len(prob) < width*height {
		return nil
	}
	labels := make([]int32, width*height)
	stack := make([]int, 0, 1024)
	boxes := make([]Box, 0, 8)
	var label int32
	for start := 0; start < len(labels); start++ {
		if labels[start] != 0 || prob[start] < textThresh {
			continue
		}
		label++
		labels[start] = label
		stack = append(stack[:0], start)
		minX, minY := start%width, start/width
		maxX, maxY := minX, minY
		sum, count := 0, 0
		for len(stack) > 0 {
			i := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			x, y := i%width, i/width
			sum += int(prob[i])
			count++
			if x < minX {
				minX = x
			}
			if x > maxX {
				maxX = x
			}
			if y < minY {
				minY = y
			}
			if y > maxY {
				maxY = y
			}
			for dy := -1; dy <= 1; dy++ {
				for dx := -1; dx <= 1; dx++ {
					nx, ny := x+dx, y+dy
					if nx < 0 || ny < 0 || nx >= width || ny >= height {
						continue
					}
					if j := ny*width + nx; labels[j] == 0 && prob[j] >= textThresh {
						labels[j] = label
						stack = append(stack, j)
					}
				}
			}
		}
		if count < minPixels || sum < count*boxThresh {
			continue
		}
		w, h := maxX-minX+1, maxY-minY+1
		pad := count * unclipNum / (unclipDen * (w + h))
		x0, y0 := max(0, minX-pad), max(0, minY-pad)
		x1, y1 := min(width-1, maxX+pad), min(height-1, maxY+pad)
		boxes = append(boxes, Box{X: x0, Y: y0, W: x1 - x0 + 1, H: y1 - y0 + 1, Score: sum / count})
	}
	sortBoxes(boxes)
	return boxes
}

// sortBoxes orders boxes by score (best first), then top to bottom and left to
// right, so the result does not depend on map scan order.
func sortBoxes(boxes []Box) {
	for i := 1; i < len(boxes); i++ {
		for j := i; j > 0 && boxLess(boxes[j], boxes[j-1]); j-- {
			boxes[j], boxes[j-1] = boxes[j-1], boxes[j]
		}
	}
}

func boxLess(a, b Box) bool {
	if a.Score != b.Score {
		return a.Score > b.Score
	}
	if a.Y != b.Y {
		return a.Y < b.Y
	}
	return a.X < b.X
}
