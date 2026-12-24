package main

// enhance.go - normalization of scanned spines: removes flash/glare hotspots,
// flattens uneven lighting and boosts print-like contrast while keeping the
// surface colour and printed text intact.
//
// Integer math only: src/engine/enhance.ts mirrors this file function for
// function, and both sides are pinned by the same fixture.

import "sort"

const (
	cellsPerShortSide = 4
	targetBackground  = 165
	baselinePercent   = 10
	glareMin          = 10
	gainMin           = 90
	gainMax           = 768
	contrastNum       = 13
	contrastDen       = 10
	targetMedian      = 160
	saturationNum     = 11
	saturationDen     = 10
	clippedBackground = 200
)

type colorGrid struct {
	nx, ny, cs int
	r, g, b    []int
}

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

func cellMedian(hist []int, count int) int {
	sum := 0
	for v := 0; v < 256; v++ {
		sum += hist[v]
		if sum*2 > count {
			return v
		}
	}
	return 255
}

// buildCells takes the median RGB of every cell over 256-bin histograms:
// O(pixels), no sorting. Thin text strokes vanish in the median.
func buildCells(rgba []byte, width, height, cs int) colorGrid {
	nx := (width + cs - 1) / cs
	ny := (height + cs - 1) / cs
	count := nx * ny
	hists := make([]int, count*3*256)
	sizes := make([]int, count)
	for y := 0; y < height; y++ {
		gy := y / cs
		for x := 0; x < width; x++ {
			gx := x / cs
			cell := gy*nx + gx
			sizes[cell]++
			i := (y*width + x) * 4
			hists[cell*768+int(rgba[i])]++
			hists[cell*768+256+int(rgba[i+1])]++
			hists[cell*768+512+int(rgba[i+2])]++
		}
	}
	grid := colorGrid{
		nx: nx,
		ny: ny,
		cs: cs,
		r:  make([]int, count),
		g:  make([]int, count),
		b:  make([]int, count),
	}
	for cell := 0; cell < count; cell++ {
		base := cell * 768
		grid.r[cell] = cellMedian(hists[base:base+256], sizes[cell])
		grid.g[cell] = cellMedian(hists[base+256:base+512], sizes[cell])
		grid.b[cell] = cellMedian(hists[base+512:base+768], sizes[cell])
	}
	return grid
}

func cellAt(grid colorGrid, cell, c int) int {
	if c == 0 {
		return grid.r[cell]
	}
	if c == 1 {
		return grid.g[cell]
	}
	return grid.b[cell]
}

func sampleGrid(grid colorGrid, x, y int, out *[3]int) {
	cs := grid.cs
	qx := (2*x + 1 - cs) * 256 / (2 * cs)
	if qx < 0 {
		qx = 0
	}
	maxX := (grid.nx - 1) * 256
	if qx > maxX {
		qx = maxX
	}
	x0 := qx / 256
	tx := qx - x0*256
	x1 := x0 + 1
	if x1 >= grid.nx {
		x1 = x0
	}
	qy := (2*y + 1 - cs) * 256 / (2 * cs)
	if qy < 0 {
		qy = 0
	}
	maxY := (grid.ny - 1) * 256
	if qy > maxY {
		qy = maxY
	}
	y0 := qy / 256
	ty := qy - y0*256
	y1 := y0 + 1
	if y1 >= grid.ny {
		y1 = y0
	}
	i00 := y0*grid.nx + x0
	i10 := y0*grid.nx + x1
	i01 := y1*grid.nx + x0
	i11 := y1*grid.nx + x1
	for c := 0; c < 3; c++ {
		a := cellAt(grid, i00, c)
		b := cellAt(grid, i10, c)
		d := cellAt(grid, i01, c)
		e := cellAt(grid, i11, c)
		top := a*(256-tx) + b*tx
		bottom := d*(256-tx) + e*tx
		out[c] = (top*(256-ty) + bottom*ty + 32768) / 65536
	}
}

// normalizedBackground estimates and removes the additive white flash glare,
// borrows diffuse chroma for clipped cells and normalizes cell brightness.
func normalizedBackground(bg colorGrid) colorGrid {
	count := bg.nx * bg.ny
	mins := make([]int, count)
	for cell := 0; cell < count; cell++ {
		m := bg.r[cell]
		if bg.g[cell] < m {
			m = bg.g[cell]
		}
		if bg.b[cell] < m {
			m = bg.b[cell]
		}
		mins[cell] = m
	}
	sorted := append([]int(nil), mins...)
	sort.Ints(sorted)
	baseline := sorted[count/baselinePercent]
	excess := make([]int, count)
	for cell := 0; cell < count; cell++ {
		e := mins[cell] - baseline
		if e < 0 {
			e = 0
		}
		excess[cell] = e
	}
	corrected := make([]int, count*3)
	for cell := 0; cell < count; cell++ {
		r, g, b := bg.r[cell], bg.g[cell], bg.b[cell]
		e := excess[cell]
		dr, dg, db := maxInt(0, r-e), maxInt(0, g-e), maxInt(0, b-e)
		if e > glareMin {
			mx0 := maxInt(r, maxInt(g, b))
			mx := maxInt(dr, maxInt(dg, db))
			mn := minInt(dr, minInt(dg, db))
			lowSat := mx > 0 && (mx-mn)*100 < mx*35
			if mx0 >= 250 || lowSat {
				gx := cell % bg.nx
				gy := cell / bg.nx
				best := -1
				accR, accG, accB, matches := 0, 0, 0, 0
				for other := 0; other < count; other++ {
					if excess[other] > glareMin {
						continue
					}
					ox := other % bg.nx
					oy := other / bg.nx
					dist := absInt(ox-gx)*2 + absInt(oy-gy)
					sr, sg, sb := bg.r[other], bg.g[other], bg.b[other]
					sum := sr + sg + sb
					if sum <= 10 {
						continue
					}
					if best < 0 || dist < best {
						best = dist
						accR, accG, accB, matches = 0, 0, 0, 0
					}
					if dist == best {
						accR += sr * 256 / sum
						accG += sg * 256 / sum
						accB += sb * 256 / sum
						matches++
					}
				}
				if matches > 0 {
					chR, chG, chB := accR/matches, accG/matches, accB/matches
					lum := luma(dr, dg, db)
					chromaLuma := (chR*77 + chG*150 + chB*29) / 256
					if chromaLuma > 5 {
						dr = lum * chR / chromaLuma
						dg = lum * chG / chromaLuma
						db = lum * chB / chromaLuma
					}
				}
			}
		}
		corrected[cell*3] = dr
		corrected[cell*3+1] = dg
		corrected[cell*3+2] = db
	}
	out := colorGrid{
		nx: bg.nx,
		ny: bg.ny,
		cs: bg.cs,
		r:  make([]int, count),
		g:  make([]int, count),
		b:  make([]int, count),
	}
	for cell := 0; cell < count; cell++ {
		r := corrected[cell*3]
		g := corrected[cell*3+1]
		b := corrected[cell*3+2]
		y := luma(r, g, b)
		if y < 1 {
			y = 1
		}
		gain := targetBackground * 256 / y
		if gain < gainMin {
			gain = gainMin
		} else if gain > gainMax {
			gain = gainMax
		}
		out.r[cell] = r * gain / 256
		out.g[cell] = g * gain / 256
		out.b[cell] = b * gain / 256
	}
	return out
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// EnhanceImage returns a glare-free, evenly lit, high-contrast copy of RGBA
// pixels: same size, alpha preserved. Invalid buffers yield nil.
func EnhanceImage(rgba []byte, width, height int) []byte {
	if width < 1 || height < 1 || len(rgba) < width*height*4 {
		return nil
	}
	n := width * height
	cs := (minInt(width, height) + 2) / cellsPerShortSide
	if cs < 4 {
		cs = 4
	}
	bg := buildCells(rgba, width, height, cs)
	norm := normalizedBackground(bg)
	var bgSample, normSample [3]int
	flat := make([]int, n*3)
	lumas := make([]byte, n)
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			i := y*width + x
			j := i * 4
			sampleGrid(bg, x, y, &bgSample)
			sampleGrid(norm, x, y, &normSample)
			r, g, b := int(rgba[j]), int(rgba[j+1]), int(rgba[j+2])
			bgMin := minInt(bgSample[0], minInt(bgSample[1], bgSample[2]))
			bgMax := maxInt(bgSample[0], maxInt(bgSample[1], bgSample[2]))
			var outR, outG, outB int
			if bgMax >= 250 || bgMin >= clippedBackground {
				detail := minInt(r, minInt(g, b)) - bgMin
				outR = clampByte(normSample[0] + detail)
				outG = clampByte(normSample[1] + detail)
				outB = clampByte(normSample[2] + detail)
			} else {
				outR = clampByte(normSample[0] + r - bgSample[0])
				outG = clampByte(normSample[1] + g - bgSample[1])
				outB = clampByte(normSample[2] + b - bgSample[2])
			}
			flat[i*3] = outR
			flat[i*3+1] = outG
			flat[i*3+2] = outB
			lumas[i] = byte(luma(outR, outG, outB))
		}
	}
	sortedLumas := append([]byte(nil), lumas...)
	sort.Slice(sortedLumas, func(i, j int) bool { return sortedLumas[i] < sortedLumas[j] })
	mid := int(sortedLumas[n/2])
	out := make([]byte, n*4)
	for i := 0; i < n; i++ {
		r, g, b := flat[i*3], flat[i*3+1], flat[i*3+2]
		y := int(lumas[i])
		ny := (y-mid)*contrastNum/contrastDen + targetMedian
		r2, g2, b2 := 0, 0, 0
		if y > 0 {
			r2 = r * ny / y
			g2 = g * ny / y
			b2 = b * ny / y
		}
		y2 := luma(r2, g2, b2)
		satR := (r2*saturationDen + (r2-y2)*(saturationNum-saturationDen)) / saturationDen
		satG := (g2*saturationDen + (g2-y2)*(saturationNum-saturationDen)) / saturationDen
		satB := (b2*saturationDen + (b2-y2)*(saturationNum-saturationDen)) / saturationDen
		out[i*4] = byte(clampByte(satR))
		out[i*4+1] = byte(clampByte(satG))
		out[i*4+2] = byte(clampByte(satB))
		out[i*4+3] = rgba[i*4+3]
	}
	return out
}
