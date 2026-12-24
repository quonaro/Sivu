package main

// mask.go - postprocess for the saliency detector: it outputs one probability
// per pixel, and the object is the largest connected region above a threshold.
//
// Integer math only: src/engine/mask.ts mirrors this file function for
// function.

// MaskBox is the bounding box of a connected region of a mask, in mask pixels.
type MaskBox struct {
	X, Y, W, H, Area int
}

// LargestRegion finds the bounding box of the largest 8-connected region of a
// probability map (values 0..255) above threshold. ok is false when nothing is
// above the threshold.
func LargestRegion(mask []byte, width, height, threshold int) (box MaskBox, ok bool) {
	if width < 1 || height < 1 || len(mask) < width*height {
		return MaskBox{}, false
	}
	labels := make([]byte, width*height)
	stack := make([]int, 0, 1024)
	for start := 0; start < len(labels); start++ {
		if labels[start] != 0 || int(mask[start]) < threshold {
			continue
		}
		labels[start] = 1
		stack = append(stack[:0], start)
		minX, minY := start%width, start/width
		maxX, maxY := minX, minY
		count := 0
		for len(stack) > 0 {
			i := stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			x, y := i%width, i/width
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
					if j := ny*width + nx; labels[j] == 0 && int(mask[j]) >= threshold {
						labels[j] = 1
						stack = append(stack, j)
					}
				}
			}
		}
		if !ok || count > box.Area {
			box = MaskBox{X: minX, Y: minY, W: maxX - minX + 1, H: maxY - minY + 1, Area: count}
			ok = true
		}
	}
	return box, ok
}
