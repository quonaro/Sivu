package main

import (
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

func isPGMSpace(c byte) bool {
	return c == ' ' || c == '\n' || c == '\r' || c == '\t'
}

// readPGM loads a binary (P5) grayscale image.
func readPGM(t *testing.T, path string) (gray []byte, width, height int) {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	fields := make([]string, 0, 4)
	for i := 0; len(fields) < 4; {
		for i < len(raw) && isPGMSpace(raw[i]) {
			i++
		}
		if i < len(raw) && raw[i] == '#' {
			for i < len(raw) && raw[i] != '\n' {
				i++
			}
			continue
		}
		start := i
		for i < len(raw) && !isPGMSpace(raw[i]) {
			i++
		}
		fields = append(fields, string(raw[start:i]))
		if len(fields) == 4 {
			i++ // one whitespace after the max value, then the pixels
			width, _ = strconv.Atoi(fields[1])
			height, _ = strconv.Atoi(fields[2])
			if fields[0] != "P5" || len(raw) < i+width*height {
				t.Fatalf("%s: not a binary grayscale image", path)
			}
			return raw[i : i+width*height], width, height
		}
	}
	t.Fatalf("%s: truncated header", path)
	return nil, 0, 0
}

func TestDetectBookFrames(t *testing.T) {
	// Rects shared with src/engine/detect.test.ts - change both sides together.
	// The frames are grayscale stills of a hand-held book; the box has to land
	// on the spine, not on the arm or the background.
	cases := []struct {
		file string
		want Rect
	}{
		{"spine-tilted.pgm", Rect{X: 29, Y: 83, W: 26, H: 64}},
		{"spine-upright.pgm", Rect{X: 36, Y: 21, W: 19, H: 140}},
		{"spine-hand.pgm", Rect{X: 38, Y: 25, W: 18, H: 136}},
		{"spine-shelf.pgm", Rect{X: 38, Y: 23, W: 18, H: 138}},
	}
	for _, tc := range cases {
		t.Run(tc.file, func(t *testing.T) {
			gray, width, height := readPGM(t, filepath.Join("testdata", tc.file))
			got, ok := DetectBook(gray, width, height)
			if !ok {
				t.Fatalf("no book found in %dx%d frame", width, height)
			}
			if got != tc.want {
				t.Fatalf("got %+v, want %+v", got, tc.want)
			}
			if got.W > width/2 || got.H > height*9/10 {
				t.Fatalf("box %+v is not tighter than the frame", got)
			}
		})
	}
}

// flatFrame builds a bright rectangle on a dark background.
func flatFrame(width, height int) []byte {
	frame := make([]byte, width*height)
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			v := byte(30)
			if x >= 30 && x < 66 && y >= 20 && y < 108 {
				v = 200
			}
			frame[y*width+x] = v
		}
	}
	return frame
}

func TestDetectBookRectangle(t *testing.T) {
	got, ok := DetectBook(flatFrame(96, 128), 96, 128)
	if !ok {
		t.Fatal("no book found in a clear rectangle")
	}
	if want := (Rect{X: 29, Y: 19, W: 36, H: 88}); got != want {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}

// coverFrame puts a wide front/back cover portrait in the middle of the frame.
func coverFrame(width, height int) []byte {
	frame := make([]byte, width*height)
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			v := byte(30)
			if x >= 18 && x < 78 && y >= 20 && y < 108 {
				v = 200
			}
			frame[y*width+x] = v
		}
	}
	return frame
}

func TestDetectBookCover(t *testing.T) {
	got, ok := DetectBook(coverFrame(96, 128), 96, 128)
	if !ok {
		t.Fatal("no book found on a front/back cover")
	}
	if want := (Rect{X: 17, Y: 19, W: 60, H: 88}); got != want {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}

// offCenterFrame puts a very strong object near the left border and a weaker
// book in the middle: the guide frame is where the book is, so the border
// object must not win.
func offCenterFrame(width, height int) []byte {
	frame := make([]byte, width*height)
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			v := byte(60)
			if x >= 40 && x < 56 {
				v = 120
			}
			if x >= 2 && x < 14 {
				v = 240
			}
			frame[y*width+x] = v
		}
	}
	return frame
}

func TestDetectBookStaysNearTheMiddle(t *testing.T) {
	got, ok := DetectBook(offCenterFrame(96, 128), 96, 128)
	if !ok {
		t.Fatal("no book found")
	}
	if want := (Rect{X: 39, Y: 0, W: 16, H: 128}); got != want {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}

func TestDetectBookNoise(t *testing.T) {
	// Nothing to find: an even field and seeded noise, shared with the JS test.
	even := make([]byte, 96*128)
	for i := range even {
		even[i] = 128
	}
	if _, ok := DetectBook(even, 96, 128); ok {
		t.Fatal("found a book in an even field")
	}

	noise := make([]byte, 96*128)
	state := uint32(12345)
	for i := range noise {
		state = state*1664525 + 1013904223
		noise[i] = byte(128 + int(state>>24%40) - 20)
	}
	if _, ok := DetectBook(noise, 96, 128); ok {
		t.Fatal("found a book in noise")
	}
}

func TestDetectBookRejectsTinyFrames(t *testing.T) {
	if _, ok := DetectBook(make([]byte, 15*64), 15, 64); ok {
		t.Fatal("detected in a frame below minFrame")
	}
	if _, ok := DetectBook(make([]byte, 10), 64, 64); ok {
		t.Fatal("detected in a short buffer")
	}
}
