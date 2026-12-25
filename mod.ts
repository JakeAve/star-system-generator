// @jakeave/star-seeder — main entry (core generator + config + kinematics + view-model)
export {
  allObjects,
  findObject,
  generateSolarSystem,
  knownObjects,
} from "./src/core/generator.ts";
export { DEFAULT_CONFIG } from "./src/core/config.ts";
export { pickGiantEvent } from "./src/core/giantEvents.ts";
export { deepMerge, resolveConfig } from "./src/core/config-merge.ts";
export {
  angleAtTime,
  AU_SCALE,
  BODY_SCALE,
  eccentricAngleAtTime,
  MIN_VISUAL_RADIUS,
  orbitParams,
  orbitPosition,
  SOLAR_TO_EARTH_RADII,
  solveKepler,
  visualRadius,
} from "./src/core/kinematics.ts";
export { buildViewModel } from "./src/view/view-model.ts";
export type { ViewBody } from "./src/view/view-model.ts";
export {
  parseViewState,
  resolveFocusMode,
  serializeViewState,
} from "./src/view/url-state.ts";
export type { FocusMode, ViewState } from "./src/view/url-state.ts";
export type {
  CelestialObject,
  DeepPartial,
  GeneratorConfig,
  GiantEventDefinition,
  GiantEventType,
  ResourceDeposit,
  SolarSystem,
  Star,
} from "./src/core/types.ts";
export {
  ClimateClass,
  ObjectType,
  Resource,
  SpectralType,
} from "./src/core/types.ts";
export {
  classifyStructural,
  climateClassFor,
  equilibriumTempK,
} from "./src/core/classify.ts";
export {
  getBestRoutes,
  getBestRoutes3,
  getRoutes,
  hillRadiusAu,
  isLagrangeStable,
  lagrangePointStates,
  lagrangeWaypoint,
  massRatio,
  orbitWaypoint,
} from "./src/travel/index.ts";
export type { LagrangePoint, LagrangePointState } from "./src/travel/index.ts";
export { M_EARTH_KG, M_SUN_KG, muBody, muStar } from "./src/travel/units.ts";
export { createEphemeris, orbitPeriodDays } from "./src/travel/ephemeris.ts";
export type { Ephemeris, Place } from "./src/travel/ephemeris.ts";
export { computeOrbit } from "./src/orbit/index.ts";
export type {
  AppliedSpec,
  DistanceUnit,
  NamedOrbitType,
  OrbitBand,
  OrbitResult,
  OrbitSpec,
  OrbitUnavailable,
} from "./src/orbit/index.ts";
export {
  buildRouteViewModel,
  roleDisplayName,
  routeViewForPick,
  routeViewsForPick,
} from "./src/view/route-view-model.ts";
export type {
  RouteGhostView,
  RouteLegView,
  RouteNodeView,
  RoutePickTarget,
  RouteView,
} from "./src/view/route-view-model.ts";
export type {
  Route,
  RouteLeg,
  RouteNode,
  RouteOptions,
  TerminalTransfer,
  TravelOptions,
  Waypoint,
} from "./src/travel/types.ts";
export { EndState, RankMode, RouteNodeKind } from "./src/travel/types.ts";
