export interface GeoCoordinates {
  latitude: number;
  longitude: number;
}

let geocodingQueue: Promise<void> = Promise.resolve();
let lastRequestAt = 0;

export function geocodeAddress(address: string, signal: AbortSignal): Promise<GeoCoordinates> {
  const request = geocodingQueue.then(async () => {
    if (signal.aborted) throw new DOMException('Address lookup canceled.', 'AbortError');

    const waitTime = Math.max(0, 1000 - (Date.now() - lastRequestAt));
    if (waitTime > 0) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, waitTime));
    }
    if (signal.aborted) throw new DOMException('Address lookup canceled.', 'AbortError');
    lastRequestAt = Date.now();

    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', '1');
    url.searchParams.set('countrycodes', 'us');
    url.searchParams.set('q', address);

    let response: Response;
    try {
      response = await fetch(url, {
        headers: { 'Accept-Language': 'en-US' },
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new Error('Could not reach OpenStreetMap to look up this address.');
    }
    if (!response.ok) {
      throw new Error(`OpenStreetMap address lookup failed (HTTP ${response.status}).`);
    }

    const results: unknown = await response.json();
    if (!Array.isArray(results) || results.length === 0) {
      throw new Error('No matching address was found. Check the address and try again.');
    }

    const result = results[0];
    if (!result || typeof result !== 'object') {
      throw new Error('The address lookup returned invalid coordinates.');
    }
    const coordinates = result as Record<string, unknown>;
    if (typeof coordinates.lat !== 'string' || typeof coordinates.lon !== 'string') {
      throw new Error('The address lookup returned invalid coordinates.');
    }
    const latitude = Number(coordinates.lat);
    const longitude = Number(coordinates.lon);
    if (
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    ) {
      throw new Error('The address lookup returned invalid coordinates.');
    }

    return { latitude, longitude };
  });

  geocodingQueue = request.then(() => undefined, () => undefined);
  return request;
}
