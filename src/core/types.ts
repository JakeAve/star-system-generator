// system-seeder-2/types.ts

export enum Resource {
  Water = "water",
  Organics = "organics",
  Silicates = "silicates",
  Metals = "metals",
  HeavyMetals = "heavyMetals",
  Volatiles = "volatiles",
}

export enum ObjectType {
  Star = "star",
  RockyPlanet = "rockyPlanet",
  GasGiant = "gasGiant",
  IceGiant = "iceGiant",
  Moon = "moon",
  Asteroid = "asteroid",
  DwarfPlanet = "dwarfPlanet",
  Comet = "comet",
  SuperEarth = "superEarth",
  SubNeptune = "subNeptune",
}

export enum ClimateClass {
  Lava = "lava",
  Hot = "hot",
  Warm = "warm",
  Temperate = "temperate",
  Frozen = "frozen",
  /** Sentinel for bodies with no meaningful climate (the star). */
  None = "none",
}

export enum MigrationArchetype {
  DynamicallyCold = "dynamicallyCold",
  WarmJupiter = "warmJupiter",
  HotJupiter = "hotJupiter",
  GrandTack = "grandTack",
  CompactMultiplanet = "compactMultiplanet",
}

export enum ArchitectureClass {
  Similar = "similar",
  Ordered = "ordered",
  AntiOrdered = "antiOrdered",
  Mixed = "mixed",
}

/**
 * One mode of the (μ, σ) hyper-distribution: μ/σ govern the multiplicative
 * log-radius walk in buildRadiusChain (see massArchitecture.ts). weight is
 * relative (need not sum to 1) — drawMassArchitectureParams normalizes.
 */
export interface MassArchitectureMode {
  weight: number;
  mu: number;
  sigma: number;
}

export interface MassArchitectureConfig {
  /** First (innermost) planet's radius draw range, R⊕. */
  baseRadiusRange: { min: number; max: number };
  /** Discrete hyper-distribution over (μ, σ); tuned in Task 8 to the class-rate target. */
  hyperModes: MassArchitectureMode[];
  /** Every chain radius is clamped to this band (rocky ↔ sub-Neptune continuum). */
  radiusClamp: { min: number; max: number };
}

export interface BaseSequenceConfig {
  /** Total terrestrial planet count, star-spectral-type-dependent (M dwarfs skew to more, tighter planets). */
  countRangeBySpectralType: Record<SpectralType, { min: number; max: number }>;
  /** Inner-edge orbit, as an hz multiplier (actual AU = value × star.habitableZoneAU). */
  innerEdgeHzRange: { min: number; max: number };
  massArchitecture: MassArchitectureConfig;
}

/**
 * A giant-event outcome. "none" means the system's base sequence runs
 * untouched (Plan 3 behavior) — no giant, no reservation/sweep mechanism.
 * The other four are the physically-grounded replacements for the old
 * MigrationArchetype whole-system templates.
 */
export type GiantEventType =
  | "none"
  | "dynamicallyCold"
  | "warmJupiter"
  | "hotJupiter"
  | "grandTack";

/**
 * Defines one real (non-"none") giant event. `category` governs the
 * mechanism: "stayedPut" giants reserve their orbit before the base
 * sequence is assembled (dynamicallyCold, warmJupiter); "migrated" giants
 * sweep the base sequence's already-assembled path from `originAU` to
 * `targetAU` before landing there (hotJupiter, grandTack).
 */
export interface GiantEventDefinition {
  weight: Partial<Record<SpectralType, number>>;
  category: "stayedPut" | "migrated";
  giantCount: { min: number; max: number };
  /** hz multiplier — the giant(s)' final orbit band. */
  targetAU: { min: number; max: number };
  /** migrated only — frost-line multiplier; the sweep's other endpoint. */
  originAU?: { min: number; max: number };
  eccentricityRange?: EccentricitySpec;
  retrogradeProbability?: number;
  /** Range for each giant's own moon count. */
  moonsRange?: { min: number; max: number };
  capturedMoons?: boolean;
  /** First N giants (in cluster order) are knownAtStart. */
  knownCount?: number;
  /** migrated only — what happens to base-sequence bodies inside the swept path. */
  sweepEffect?: "delete" | "convertToBelt";
  /** Relative mix of gasGiant vs iceGiant physics among this event's giants. */
  giantTypeMix: { gasGiant: number; iceGiant: number };
  /**
   * Applied uniformly to every surviving base-sequence terrestrial planet
   * once this event resolves (moons/water/known-count) — replaces the old
   * per-archetype ArchetypeProfile.baseSequenceOverrides. Omitted fields
   * default to 0 / {0,0} / 0. The "none" event has no equivalent: its base
   * sequence runs completely untouched (see giantEvents.ts's design note).
   */
  baseSequenceOverrides?: {
    waterBonus?: number;
    moonsRange?: { min: number; max: number };
    knownCount?: number;
  };
}

/**
 * Probability/density curves for belts that fill dynamical gaps in the
 * final assembled sequence — replaces the old per-archetype static
 * asteroid/comet GenerationSlot bands.
 */
export interface BeltGapConfig {
  /** Adjacent-body separation, in mutual Hill radii, above which a step counts as a "gap". */
  minGapMutualHill: number;
  /** Chance an asteroid-population belt body is promoted to DwarfPlanet. */
  dwarfPlanetChance: number;
  giantAdjacent: {
    baseProbability: number;
    /** Added to baseProbability per 100 M⊕ of the adjacent giant, capped at 1. */
    probabilityPerHundredEarthMasses: number;
    countRange: { min: number; max: number };
    cometFraction: number;
  };
  outerEdge: {
    probability: number;
    countRange: { min: number; max: number };
    /** AU width of the synthetic gap beyond the outermost body. */
    widthAU: number;
    cometFraction: number;
  };
}

export enum SpectralType {
  A = "A",
  B = "B",
  O = "O",
  M = "M",
  K = "K",
  G = "G",
  F = "F",
}

export interface ResourceDeposit {
  resource: Resource;
  /** True richness 0–1, hidden from players */
  abundance: number;
  /** Player belief 0–1, starts at 0 */
  confidence: number;
}

export interface CelestialObject {
  id: string;
  name: string;
  type: ObjectType;
  /** Defined when type === ObjectType.Star */
  spectralType?: SpectralType;
  /** Relative to Sol. Defined when type === ObjectType.Star */
  luminosity?: number;
  /** Hz centre in AU. Defined when type === ObjectType.Star */
  habitableZoneAU?: number;
  /** AU from star (moons: AU from parent) */
  orbitRadius: number;
  /** Days for full orbit */
  orbitPeriod: number;
  /** 0 = circle, ~0.2 = elliptical */
  eccentricity: number;
  /** Earth radii (R⊕) for non-stars; solar radii (R☉) for stars */
  radius: number;
  /** Earth masses (M⊕) for non-stars; solar masses (M☉) for stars */
  mass: number;
  settlementCap: number;
  deposits: ResourceDeposit[];
  /** Non-empty for planets/giants */
  moons: CelestialObject[];
  /** Set for moons only */
  parentId?: string;
  knownAtStart: boolean;
  capturedMoon?: boolean;
  orbitalPhase: number;
  /** Argument of periapsis (radians, 0–2π): rotates the orbit's major axis. */
  periapsisAngle: number;
  /** Orbital direction: true = retrograde (reverse). Coplanar model. */
  retrograde: boolean;
  rotationPeriodDays: number;
  tidallyLocked: boolean;
  /** Black-body equilibrium temperature (K). 0 for the star (no orbit). */
  equilibriumTempK: number;
  /**
   * Derived climate band — REQUIRED on every emitted body. The star uses
   * `ClimateClass.None`. (Builder-internal partials may omit it before
   * classification runs, but `generateSolarSystem` output always sets it.)
   */
  climateClass: ClimateClass;
}

export type Star = CelestialObject & {
  type: ObjectType.Star;
  spectralType: SpectralType;
  luminosity: number;
  habitableZoneAU: number;
};

export interface SolarSystem {
  seed: number;
  star: Star;
  migrationHistory: MigrationArchetype;
  /** Top-level bodies only (no moons), sorted ascending by orbitRadius */
  objects: CelestialObject[];
}

export type ResourceWeights = Record<Resource, number>;

export interface SettlementEntry {
  cap?: number;
  min?: number;
  max?: number;
  /** cap = max(min, floor(radius × radiusMultiplier)); radius in R⊕ */
  radiusMultiplier?: number;
}

/**
 * Eccentricity generation spec. Rayleigh for most populations; uniform for
 * genuinely-eccentric ones (comets, captured moons). Discriminated by the
 * presence of `sigma`. An override (via resolveConfig) must supply a complete
 * spec of one variant — do not mix `sigma` into a uniform spec or vice-versa.
 */
export type EccentricitySpec =
  | { sigma: number; max: number }
  | { min: number; max: number };

/**
 * A generation slot inside an archetype profile.
 * The generator fires each slot once per system (subject to `probability`),
 * spawning `countRange` objects with AU in `auRange * hz`.
 */
export interface GenerationSlot {
  objectType: ObjectType | "terrestrial";
  countRange: { min: number; max: number };
  /** AU range as hz multipliers */
  auRange: { min: number; max: number };
  moonsRange?: { min: number; max: number };
  /** Overrides per-type eccentricity default for objects in this slot */
  eccentricityRange?: EccentricitySpec;
  /** Overrides per-type retrograde probability (0–1) for objects in this slot */
  retrogradeProbability?: number;
  /** Grand Tack water enrichment bonus (0–1) */
  waterBonus?: number;
  capturedMoons?: boolean;
  /** Overrides per-parent-type capture probability (0–1) for this slot's moons */
  captureProbability?: number;
  /** First N objects from this slot are knownAtStart */
  knownCount?: number;
  /** Chance an asteroid body is promoted to DwarfPlanet (0–1) */
  dwarfPlanetChance?: number;
  /** Chance this entire slot fires; default 1.0 (always) */
  probability?: number;
}

export interface ArchetypeProfile {
  weight: Partial<Record<SpectralType, number>>;
  description: string;
  slots: GenerationSlot[];
  /**
   * Applied uniformly to every base-sequence terrestrial planet this
   * archetype generates (in place of the old per-slot waterBonus/moonsRange/
   * knownCount, now that terrestrials are a single system-level sequence
   * rather than per-archetype slots). Omitted fields default to 0 / {0,0} / 0.
   */
  baseSequenceOverrides?: {
    waterBonus?: number;
    moonsRange?: { min: number; max: number };
    knownCount?: number;
  };
}

export type DeepPartial<T> = {
  [P in keyof T]?: T[P] extends Array<infer U> ? Array<U>
    : T[P] extends object ? DeepPartial<T[P]>
    : T[P];
};

export interface GeneratorConfig {
  seed?: number;
  depositsPerObject: { min: number; max: number };
  /** Probability a deposit rolls abundant (>0.65 abundance) */
  richDepositChance: number;
  /** frostLine AU = habitableZoneAU × this */
  frostLineAUFactor: number;
  radiusRanges: {
    rockyPlanet: { min: number; max: number };
    gasGiant: { min: number; max: number };
    iceGiant: { min: number; max: number };
    moon: { min: number; max: number };
    asteroid: { min: number; max: number };
    dwarfPlanet: { min: number; max: number };
    comet: { min: number; max: number };
  };
  /** Per-type density relative to Earth (ρ⊕ = 1); mass = density × radius³ */
  densityRanges: {
    rockyPlanet: { min: number; max: number };
    gasGiant: { min: number; max: number };
    iceGiant: { min: number; max: number };
    moon: { min: number; max: number };
    asteroid: { min: number; max: number };
    dwarfPlanet: { min: number; max: number };
    comet: { min: number; max: number };
  };
  /** Default eccentricity range per object type; overridden by slot.eccentricityRange */
  eccentricityDefaults: Record<ObjectType, EccentricitySpec>;
  capturedMoonEccentricity: EccentricitySpec;
  /** Per-parent-type capture probability; overridden by slot.captureProbability */
  captureProbabilityDefaults: Record<ObjectType, number>;
  /** Probability a captured moon orbits retrograde */
  capturedMoonRetrograde: number;
  /** Default retrograde probability per object type; overridden by slot.retrogradeProbability */
  retrogradeDefaults: Record<ObjectType, number>;
  resourceWeights: Record<ObjectType, ResourceWeights>;
  frostLineMultipliers: Record<Resource, { inner: number; outer: number }>;
  settlementConfig: {
    gasGiant: SettlementEntry;
    iceGiant: SettlementEntry;
    asteroid: SettlementEntry;
    moonInner: SettlementEntry;
    moonOuter: SettlementEntry;
    dwarfPlanet: SettlementEntry;
    rockyPlanet: SettlementEntry;
    comet: SettlementEntry;
  };
  archetypeProfiles: Record<MigrationArchetype, ArchetypeProfile>;
  starLuminosity: Record<SpectralType, [number, number]>;
  starMass: Record<SpectralType, [number, number]>;
  starRadius: Record<SpectralType, [number, number]>;
  starWeights: Array<{ value: SpectralType; weight: number }>;
  /** Distance band (fraction of parent Hill radius) for regular moons */
  regularMoonHillRange: { min: number; max: number };
  /** Distance band (fraction of parent Hill radius) for captured moons */
  capturedMoonHillRange: { min: number; max: number };
  tidalLockThresholdDays: { planet: number; moon: number };
  /**
   * Mutual-Hill-radius spacing between adjacent major bodies. Δ is the number of
   * mutual Hill radii between neighbours; the observed exoplanet distribution
   * peaks near 12, averages ~21.7 with σ≈9.5, and has a dynamical-stability
   * floor near 10. See docs/research/2026-06-29-generator-realism-assessment.md.
   */
  dynamicalSpacing: {
    floorMutualHill: number;
    meanMutualHill: number;
    sigmaMutualHill: number;
  };
  baseSequence: BaseSequenceConfig;
  giantEvents: Record<Exclude<GiantEventType, "none">, GiantEventDefinition>;
  noneEventWeight: Partial<Record<SpectralType, number>>;
  beltGaps: BeltGapConfig;
  /** "Low" orbit altitude as a fraction of the body's radius above its surface. */
  lowOrbitAltitudeFraction: number;
  /** Equilibrium-temperature model + climate-band thresholds (K). */
  climate: {
    tEqCoeff: number;
    albedo: number;
    lavaMinK: number;
    hotMinK: number;
    warmMinK: number;
    temperateMinK: number;
  };
  /** Structural-classification thresholds. */
  planetClass: {
    giantGasMinR: number;
    giantIceMinR: number;
    superEarthMinR: number;
    rockyDensityMinRho: number;
  };
  /** Insolation-driven envelope-retention model for terrestrial draws. */
  envelopeModel: {
    floor: number;
    ceil: number;
    tMidK: number;
    tWidthK: number;
    rocky: {
      radius: { min: number; max: number };
      density: { min: number; max: number };
      radiusBias: number;
    };
    enveloped: {
      radius: { min: number; max: number };
      density: { min: number; max: number };
    };
  };
  rotationPeriodDays: {
    gasGiant: { min: number; max: number };
    iceGiant: { min: number; max: number };
    rockyPlanet: { min: number; max: number };
    asteroid: { min: number; max: number };
    dwarfPlanet: { min: number; max: number };
    moon: { min: number; max: number };
    comet: { min: number; max: number };
  };
}
