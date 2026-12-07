const DEFAULT_LOCATION_IMAGE_PATHS: Record<string, string> = {
  'loc-anytime-fitness': '/location-images/anytime-fitness.jpg',
  'loc-bomgaars': '/location-images/bomgaars.jpg',
  'loc-church-of-christ': '/location-images/church-of-christ.jpg',
  'loc-dearborn-co-animal-clinic': '/location-images/dearborn-co-animal-clinic.jpg',
  'loc-eads-holding-dollar-tree': '/location-images/eads-holding-dollar-tree.jpg',
  'loc-edward-jones-bank-tpra': '/location-images/edward-jones-bank-tpra.jpg',
  'loc-fortis-security-products': '/location-images/fortis-security-products.jpg',
  'loc-indiana-treatment-center': '/location-images/indiana-treatment-center.jpg',
  'loc-miami-fort-power-plant': '/location-images/miami-fort-power-plant.jpg',
  'loc-ridgewood': '/location-images/ridgewood.jpg',
  'loc-tidal-wave-carwash': '/location-images/tidal-wave-carwash.jpg',
  'loc-verizon-plaza': '/location-images/verizon-plaza.jpg',
};

export function getLocationImageUrl(location: { id: string; imageUrl?: string | null }): string | null {
  return location.imageUrl || DEFAULT_LOCATION_IMAGE_PATHS[location.id] || null;
}
