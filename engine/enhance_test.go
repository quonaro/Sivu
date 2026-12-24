package main

import "testing"

// TestEnhanceImage pins the lighting-flatten + per-channel auto-levels
// pipeline on a small gradient with a dark blot, a glare spot and a
// semi-transparent pixel. The same fixture lives in src/engine/enhance.test.ts.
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
		148, 112, 60, 255, 172, 125, 66, 255, 189, 131, 66, 255, 197, 126, 58, 255, 205, 123, 52, 255,
		211, 119, 44, 255, 227, 124, 44, 255, 253, 135, 49, 255, 157, 127, 77, 255, 182, 140, 83, 255,
		198, 146, 82, 255, 206, 142, 74, 255, 213, 138, 68, 255, 222, 134, 60, 255, 237, 138, 60, 255,
		255, 150, 66, 255, 158, 136, 88, 255, 183, 150, 95, 255, 198, 154, 94, 255, 36, 27, 18, 255, 216,
		146, 78, 255, 222, 142, 71, 255, 238, 146, 71, 255, 255, 159, 76, 255, 155, 141, 96, 255, 180,
		155, 103, 255, 195, 157, 100, 255, 201, 154, 92, 255, 209, 150, 85, 255, 218, 145, 77, 255, 234,
		148, 74, 255, 255, 162, 81, 255, 149, 144, 103, 255, 174, 158, 110, 255, 190, 163, 108, 255, 197,
		157, 98, 255, 205, 153, 90, 255, 255, 255, 249, 128, 228, 151, 80, 255, 255, 165, 87, 255, 145,
		149, 111, 255, 168, 162, 118, 255, 183, 166, 116, 255, 191, 160, 104, 255, 199, 155, 95, 255,
		208, 151, 87, 255, 224, 153, 84, 255, 251, 167, 91, 255,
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

func TestEnhanceImageInvalid(t *testing.T) {
	if got := EnhanceImage(make([]byte, 3), 2, 2); got != nil {
		t.Fatalf("got %v for a short buffer", got)
	}
	if got := EnhanceImage(nil, 0, 0); got != nil {
		t.Fatalf("got %v for an empty image", got)
	}
}
