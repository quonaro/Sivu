package main

import "testing"

// TestTextBoxes pins the binarize -> component -> score -> unclip pipeline on
// a map with one real line of text, one faint blob and one speck. The same map
// and expected box live in src/engine/textbox.test.ts.
func TestTextBoxes(t *testing.T) {
	const w, h = 64, 96
	prob := make([]byte, w*h)
	fill := func(x0, y0, x1, y1 int, v byte) {
		for y := y0; y < y1; y++ {
			for x := x0; x < x1; x++ {
				prob[y*w+x] = v
			}
		}
	}
	fill(20, 10, 30, 90, 200) // a strong vertical line of text
	fill(50, 50, 55, 55, 100) // below boxThresh: dropped
	fill(5, 5, 7, 7, 255)     // 4 pixels: a speck, dropped

	got := TextBoxes(prob, w, h)
	want := Box{X: 14, Y: 4, W: 22, H: 92, Score: 200}
	if len(got) != 1 || got[0] != want {
		t.Fatalf("got %+v, want [%+v]", got, want)
	}
}

func TestTextBoxesEmpty(t *testing.T) {
	if got := TextBoxes(nil, 0, 0); got != nil {
		t.Fatalf("got %+v for an empty map", got)
	}
	if got := TextBoxes(make([]byte, 10), 8, 8); got != nil {
		t.Fatalf("got %+v for a short buffer", got)
	}
	if got := TextBoxes(make([]byte, 8*8), 8, 8); len(got) != 0 {
		t.Fatalf("got %+v for an empty map", got)
	}
}
