package main

// enhance.go - conservative photo normalization for scanned covers and spines:
// mild luminance contrast around the median, a small saturation lift and a
// soft luminance unsharp mask. Colour ratios stay intact; heavy restoration
// (glare, fading, uneven light) is done by the learned ONNX model.
//
// Integer math only: src/engine/enhance.ts mirrors this file function for
// function, and both sides are pinned by the same fixture.

const (
	lowPercent      = 2
	highPercent     = 98
	scaleMin        = 256
	scaleMax        = 320
	targetRange     = 224
	saturationNum   = 110
	saturationDen   = 100
	sharpenNum      = 30
	sharpenDen      = 100
	detailLimit     = 10
	binomialDivisor = 16
)

func luma(r, g, b int) int {
	return (r*77 + g*150 + b*29) / 256
}

func clampByte(v int) int {
	if v < 0 {
		return 0
	}
	if v > 255 {
		return 255
	}
	return v
}

func clampInt(v, lo, hi int) int {
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

// percentile returns the value at percent of count samples in a 256-bin histogram.
func percentile(hist []int, count, percent int) int {
	target := count * percent / 100
	sum := 0
	for v := 0; v < 256; v++ {
		sum += hist[v]
		if sum > target {
			return v
		}
	}
	return 255
}

// EnhanceImage returns a gently normalized copy of RGBA pixels with the same
// size and alpha. Short or invalid buffers yield nil.
func EnhanceImage(rgba []byte, width, height int) []byte {
	if width < 1 || height < 1 || len(rgba) < width*height*4 {
		return nil
	}
	n := width * height
	hist := make([]int, 256)
	lumas0 := make([]int, n)
	for i := 0; i < n; i++ {
		j := i * 4
		y := luma(int(rgba[j]), int(rgba[j+1]), int(rgba[j+2]))
		lumas0[i] = y
		hist[y]++
	}
	lo := percentile(hist, n, lowPercent)
	hi := percentile(hist, n, highPercent)
	midtone := (lo + hi) / 2
	spread := hi - lo
	if spread < 1 {
		spread = 1
	}
	scale := clampInt(targetRange*256/spread, scaleMin, scaleMax)

	flat := make([]int, n*3)
	lumas := make([]int, n)
	for i := 0; i < n; i++ {
		j := i * 4
		y0 := lumas0[i]
		yc := clampByte(midtone + (y0-midtone)*scale/256)
		r0 := int(rgba[j])
		g0 := int(rgba[j+1])
		b0 := int(rgba[j+2])
		r, g, b := yc, yc, yc
		if y0 > 0 {
			r = r0 * yc / y0
			g = g0 * yc / y0
			b = b0 * yc / y0
		}
		r = clampByte(r)
		g = clampByte(g)
		b = clampByte(b)
		y1 := luma(r, g, b)
		r = clampByte(r + (r-y1)*(saturationNum-saturationDen)/saturationDen)
		g = clampByte(g + (g-y1)*(saturationNum-saturationDen)/saturationDen)
		b = clampByte(b + (b-y1)*(saturationNum-saturationDen)/saturationDen)
		flat[i*3] = r
		flat[i*3+1] = g
		flat[i*3+2] = b
		lumas[i] = luma(r, g, b)
	}

	tmp := make([]int, n)
	for y := 0; y < height; y++ {
		row := y * width
		for x := 0; x < width; x++ {
			xm2 := x - 2
			if xm2 < 0 {
				xm2 = 0
			}
			xm1 := x - 1
			if xm1 < 0 {
				xm1 = 0
			}
			xp1 := x + 1
			if xp1 >= width {
				xp1 = width - 1
			}
			xp2 := x + 2
			if xp2 >= width {
				xp2 = width - 1
			}
			tmp[row+x] = (lumas[row+xm2] +
				4*lumas[row+xm1] +
				6*lumas[row+x] +
				4*lumas[row+xp1] +
				lumas[row+xp2] + 8) / binomialDivisor
		}
	}
	blur := make([]int, n)
	for y := 0; y < height; y++ {
		ym2 := y - 2
		if ym2 < 0 {
			ym2 = 0
		}
		ym1 := y - 1
		if ym1 < 0 {
			ym1 = 0
		}
		yp1 := y + 1
		if yp1 >= height {
			yp1 = height - 1
		}
		yp2 := y + 2
		if yp2 >= height {
			yp2 = height - 1
		}
		ym2 *= width
		ym1 *= width
		yp1 *= width
		yp2 *= width
		row := y * width
		for x := 0; x < width; x++ {
			blur[row+x] = (tmp[ym2+x] + 4*tmp[ym1+x] + 6*tmp[row+x] + 4*tmp[yp1+x] + tmp[yp2+x] + 8) / binomialDivisor
		}
	}

	out := make([]byte, n*4)
	for i := 0; i < n; i++ {
		j := i * 4
		detail := clampInt((lumas[i]-blur[i])*sharpenNum/sharpenDen, -detailLimit, detailLimit)
		out[j] = byte(clampByte(flat[i*3] + detail))
		out[j+1] = byte(clampByte(flat[i*3+1] + detail))
		out[j+2] = byte(clampByte(flat[i*3+2] + detail))
		out[j+3] = rgba[j+3]
	}
	return out
}
