import type { TargetArea } from "./types";

export const longTermTargetAreas: TargetArea[] = ["肩颈", "上背", "胸肩", "腰背", "手腕与前臂", "臀腿"];
export const longTermDurationOptions = Array.from({ length: 10 }, (_, index) => (index + 1) * 30);
export const maxPreferenceDurationSec = 300;
