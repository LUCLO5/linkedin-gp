import type { Stage } from '../career/analyze';

export interface TrackStage extends Stage {
  index: number;
  s0: number;
  s1: number;
  turns: number;
}
export interface Turn {
  s0: number;
  s1: number;
  apex: number;
  angle: number;
  radius: number;
}
export interface SkillZone {
  s0: number;
  s1: number;
  d: number;
  label: string;
}
export interface CertToken {
  s: number;
  d: number;
  label: string;
  date: number | null;
}
export interface Landmark {
  s: number;
  side: 1 | -1;
  label: string;
  date: number;
}
export interface Ramp {
  s0: number;
  lip: number;
  label: string;
  stage: number;
}

export interface Track {
  id: string;
  seed: number;
  n: number;
  ds: number;
  length: number;
  half: number;
  /** Centre line. Heading 0 points along +z; +d is to the driver's left. */
  x: Float64Array;
  y: Float64Array;
  z: Float64Array;
  tx: Float64Array;
  tz: Float64Array;
  heading: Float64Array;
  kappa: Float64Array;
  bank: Float64Array;
  /** Racing line: lateral offset and the speed a clean lap carries there. */
  line: Float64Array;
  lineSpeed: Float64Array;
  stageOf: Uint8Array;
  stages: TrackStage[];
  turns: Turn[];
  skills: SkillZone[];
  certs: CertToken[];
  landmarks: Landmark[];
  ramps: Ramp[];
  startS: number;
  finishS: number;
  difficulty: { score: number; stars: number; name: string };
  climb: number;
}
