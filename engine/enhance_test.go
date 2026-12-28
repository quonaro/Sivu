package main

import "testing"

// TestEnhanceImage pins the conservative contrast/saturation/sharpen pass on a
// small gradient with a dark blot, a white spot and a semi-transparent pixel.
// The same fixture lives in src/engine/enhance.test.ts.
func TestEnhanceImage(t *testing.T) {
	const w, h = 8, 6
	rgba := make([]byte, w*h*4)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			i := (y*w + x) * 4
			rgba[i] = byte(80 + x*20 + y*5)
			rgba[i+1] = byte(60 + x*10 + y*12)
			rgba[i+2] = byte(30 + x*5 + y*15)
			rgba[i+3] = 255
		}
	}
	i := (2*w + 3) * 4
	rgba[i], rgba[i+1], rgba[i+2] = 20, 20, 20
	i = (4*w + 5) * 4
	rgba[i], rgba[i+1], rgba[i+2], rgba[i+3] = 255, 255, 255, 128

	want := []byte{
		79, 58, 25, 255, 101, 69, 30, 255, 123, 80, 36, 255, 144, 90, 40, 255, 164, 99,
		44, 255, 185, 109, 49, 255, 205, 118, 52, 255, 227, 129, 57, 255, 85, 71, 42, 255,
		107, 82, 47, 255, 128, 93, 52, 255, 150, 104, 57, 255, 170, 112, 61, 255, 190, 121,
		64, 255, 210, 131, 68, 255, 232, 142, 74, 255, 89, 83, 57, 255, 111, 94, 62, 255,
		135, 107, 70, 255, 10, 10, 10, 255, 175, 126, 77, 255, 194, 133, 79, 255, 215, 143,
		84, 255, 237, 154, 89, 255, 94, 95, 73, 255, 116, 106, 78, 255, 137, 117, 83, 255,
		159, 128, 88, 255, 178, 136, 91, 255, 198, 145, 94, 255, 218, 154, 98, 255, 240, 165,
		103, 255, 99, 107, 88, 255, 120, 118, 93, 255, 141, 128, 98, 255, 162, 138, 102, 255,
		181, 147, 105, 255, 255, 255, 255, 128, 222, 165, 113, 255, 245, 177, 119, 255, 105, 120,
		105, 255, 125, 130, 109, 255, 146, 141, 114, 255, 166, 150, 117, 255, 187, 160, 122, 255,
		207, 169, 125, 255, 228, 180, 130, 255, 251, 191, 136, 255,
	}
	got := EnhanceImage(rgba, w, h)
	if len(got) != len(want) {
		t.Fatalf("got len %d, want %d", len(got), len(want))
	}
	for k := range want {
		if got[k] != want[k] {
			t.Fatalf("byte %d: got %d, want %d", k, got[k], want[k])
		}
	}
}

func TestEnhanceImageKeepsMultiColourCover(t *testing.T) {
	const w, h = 30, 30
	rgba := make([]byte, w*h*4)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			i := (y*w + x) * 4
			r, g, b := 30, 25, 20
			if y >= 10 && y < 20 {
				r, g, b = 200, 35, 45
			} else if y >= 20 {
				r, g, b = 220, 210, 190
			}
			rgba[i], rgba[i+1], rgba[i+2], rgba[i+3] = byte(r), byte(g), byte(b), 255
		}
	}
	got := EnhanceImage(rgba, w, h)
	red := got[(15*w+15)*4 : (15*w+15)*4+4]
	if int(red[0]) <= 2*int(red[1]) || int(red[0]) <= 2*int(red[2]) {
		t.Fatalf("red band lost its hue: %v", red)
	}
	if y := luma(int(got[(5*w+5)*4]), int(got[(5*w+5)*4+1]), int(got[(5*w+5)*4+2])); y > 60 {
		t.Fatalf("dark area washed out: luma %d", y)
	}
	if y := luma(int(got[(25*w+25)*4]), int(got[(25*w+25)*4+1]), int(got[(25*w+25)*4+2])); y < 170 {
		t.Fatalf("paper area darkened: luma %d", y)
	}
}

func TestEnhanceImageInvalid(t *testing.T) {
	if got := EnhanceImage(make([]byte, 3), 2, 2); got != nil {
		t.Fatalf("got %v for a short buffer", got)
	}
	if got := EnhanceImage(nil, 0, 0); got != nil {
		t.Fatalf("got %v for an empty image", got)
	}
}
