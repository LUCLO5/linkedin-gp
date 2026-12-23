/** Every career → track mapping in one place. Change a number here and every track follows. */
export const TRACK_CONFIG = {
  sampleSpacing: 2,
  halfWidth: 8,
  length: { base: 1500, perYear: 165, min: 1900, max: 6200, minPerRole: 230, minEducation: 420 },
  /** Employment gaps: bridges over open water. */
  bridge: { base: 130, perMonth: 26, min: 170, max: 560, arch: 7 },
  /** Promotions: climb, launch, land. Altitude is seniority. */
  promotion: { climb: 11, perLevel: 3.5, climbRun: 130, kickerRun: 28, kickerSlope: 0.15, drop: 4, landing: 170 },
  /** Career changes: the sharpest corners on the track. */
  change: { radius: 44, minAngle: 84, maxAngle: 104, descend: 7 },
  /** Same line of work, new employer: a flowing direction change. */
  move: { radius: 82, minAngle: 48, maxAngle: 66, descend: 3 },
  altitude: { start: 5, min: 4.5, max: 84 },
  maxHeading: 1.25,
  skills: { max: 12, length: 34, halfWidth: 2.5, boost: 0.22 },
  certifications: { max: 12, boost: 0.3, radius: 2.7 },
  milestones: { max: 8 },
  /** Cruise grip used to work out racing-line speeds. */
  physicsHints: { grip: 30.5, brake: 27, topSpeed: 80 },
} as const;
export type TrackConfig = typeof TRACK_CONFIG;
