export type PropertyType =
  | 'APARTMENT'
  | 'INDEPENDENT_HOUSE'
  | 'RESIDENTIAL_COMPLEX'

export const PROPERTY_TYPE_OPTIONS: Array<{ value: PropertyType; label: string }> = [
  { value: 'APARTMENT', label: 'Apartment' },
  { value: 'INDEPENDENT_HOUSE', label: 'Independent House' },
  { value: 'RESIDENTIAL_COMPLEX', label: 'Residential Complex' },
]

export function formatPropertyType(type: PropertyType): string {
  switch (type) {
    case 'APARTMENT':
      return 'Apartment'
    case 'INDEPENDENT_HOUSE':
      return 'Independent House'
    case 'RESIDENTIAL_COMPLEX':
      return 'Residential Complex'
  }
}

export interface BuildingBlock {
  id: string
  property_id: string
  block_name: string
  total_floors: number
}

export interface ApartmentUnit {
  id: string
  property_id: string
  block_id: string | null
  unit_number: string
  floor_number: number
  bedrooms: number
  bathrooms: number
  area_sqft: number
  created_at: string
  updated_at: string
}

export interface Property {
  id: string
  owner_id: string
  property_name: string
  property_type: PropertyType
  address: string
  city: string
  state: string
  postal_code: string
  total_floors: number
  description: string | null
  created_at: string
  updated_at: string
}

export interface PropertyDetail extends Property {
  blocks: BuildingBlock[]
  units: ApartmentUnit[]
}

export interface PropertyCreatePayload {
  property_name: string
  property_type: PropertyType
  address: string
  city: string
  state: string
  postal_code: string
  total_floors: number
  description: string | null
}

export type PropertyUpdatePayload = Partial<PropertyCreatePayload>

export interface BuildingBlockCreatePayload {
  block_name: string
  total_floors: number
}

export interface ApartmentUnitCreatePayload {
  block_id: string | null
  unit_number: string
  floor_number: number
  bedrooms: number
  bathrooms: number
  area_sqft: number
}
