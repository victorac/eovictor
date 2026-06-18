declare module "@mapbox/geojson-rewind" {
  // mutates and returns the geojson; clockwise=true gives the winding d3 wants
  export default function rewind<T>(gj: T, clockwise?: boolean): T;
}
