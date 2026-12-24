/**
 * Fixed shelf camera shared by the 2D book projection, the wooden plank and
 * the floating drag ghost. The camera never moves while books stand on a
 * shelf; a stronger turn/pitch than the original 8/5 makes each book read as a
 * real 3D box (visible cover edge and top page block) instead of a flat spine.
 */
export const SHELF_TURN_DEG = 10
export const SHELF_PITCH_DEG = 7
export const SHELF_PERSPECTIVE = 1800
