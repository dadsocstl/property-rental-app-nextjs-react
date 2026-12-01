// BTS National Transportation Noise Map. The official public services are primarily tile/image
// layers (2022 CONUS road, rail, aviation). A numeric dB at a point is only returned if a queryable
// identify/export endpoint responds; otherwise the UI can still overlay the tiles and the card says
// the point value is not available.

export const BTS_NOISE_SOURCE = {
  name: 'Bureau of Transportation Statistics, National Transportation Noise Map (2022 CONUS)',
  url: 'https://www.bts.gov/geospatial/national-transportation-noise-map',
  vintage: '2022',
};

export const BTS_NOISE_TILES = {
  road: 'https://tiles.arcgis.com/tiles/xOi1kZaI0eWDREZv/arcgis/rest/services/NTAD_Noise_2022_CONUS_road/MapServer/tile/{z}/{y}/{x}',
  rail: 'https://tiles.arcgis.com/tiles/xOi1kZaI0eWDREZv/arcgis/rest/services/NTAD_Noise_2022_CONUS_rail/MapServer/tile/{z}/{y}/{x}',
  aviation: 'https://tiles.arcgis.com/tiles/xOi1kZaI0eWDREZv/arcgis/rest/services/NTAD_Noise_2022_CONUS_aviation/MapServer/tile/{z}/{y}/{x}',
};

export function noiseOverlaySpec() {
  return {
    available: true,
    point_value_available: false,
    reason: 'The official BTS services used here are tile layers. A numeric decibel value at the property pin is not available from a verified queryable identify service, so it is not invented. The map can show the 2022 road, rail and aviation rasters, clearly labeled as a model, not a measurement.',
    tiles: BTS_NOISE_TILES,
    source: BTS_NOISE_SOURCE,
    method: 'Visual overlay of the 2022 National Transportation Noise Map tiles. 24-hour modeled transportation noise, not a reading at the porch.',
  };
}
