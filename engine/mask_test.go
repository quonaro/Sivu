package main

import "testing"

// TestLargestRegion pins the component search on a mask with one big blob and
// distractors. The same mask and expected box live in src/engine/mask.test.ts.
func TestLargestRegion(t *testing.T) {
	const w, h = 16, 12
	mask := make([]byte, w*h)
	fill := func(x0, y0, x1, y1 int, v byte) {
		for y := y0; y < y1; y++ {
			for x := x0; x < x1; x++ {
				mask[y*w+x] = v
			}
		}
	}
	fill(2, 2, 6, 6, 200)   // 16 pixels
	fill(10, 1, 14, 9, 255) // 32 pixels: the winner
	fill(0, 10, 4, 12, 90)  // below the threshold

	got, ok := LargestRegion(mask, w, h, 128)
	want := MaskBox{X: 10, Y: 1, W: 4, H: 8, Area: 32}
	if !ok || got != want {
		t.Fatalf("got %+v ok=%v, want %+v", got, ok, want)
	}
}

func TestLargestRegionEmpty(t *testing.T) {
	if _, ok := LargestRegion(nil, 0, 0, 128); ok {
		t.Fatal("found a region in an empty mask")
	}
	if _, ok := LargestRegion(make([]byte, 10), 8, 8, 128); ok {
		t.Fatal("found a region in a short buffer")
	}
	if _, ok := LargestRegion(make([]byte, 8*8), 8, 8, 128); ok {
		t.Fatal("found a region in an empty mask")
	}
}
