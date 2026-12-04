// Mock business logic for Palmway Transfers, a fictional airport transfer company.
// In a real app these functions would call your pricing service and a flight data API.
// Here they use small in-memory tables so the demo runs anywhere and costs nothing.

export const VEHICLE_TYPES = ['mini', 'sedan', 'van'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

interface Vehicle {
  label: string;
  maxPassengers: number;
  maxSuitcases: number;
  baseFareLkr: number;
  perKmLkr: number;
}

const VEHICLES: Record<VehicleType, Vehicle> = {
  mini: { label: 'Mini car', maxPassengers: 3, maxSuitcases: 2, baseFareLkr: 1500, perKmLkr: 110 },
  sedan: { label: 'Sedan', maxPassengers: 3, maxSuitcases: 3, baseFareLkr: 2000, perKmLkr: 130 },
  van: { label: 'Van', maxPassengers: 8, maxSuitcases: 8, baseFareLkr: 3000, perKmLkr: 180 },
};

// Approximate road distances from the airport (fictional data for the demo).
const DISTANCES_FROM_AIRPORT_KM: Record<string, number> = {
  negombo: 10,
  colombo: 35,
  'mount lavinia': 48,
  kandy: 105,
  sigiriya: 150,
  galle: 150,
  ella: 230,
};

const NIGHT_SURCHARGE = 0.1; // 10% between 22:00 and 05:59

export interface FareInput {
  vehicleType: string;
  destination?: string;
  distanceKm?: number;
  pickupHour?: number; // 0-23, local time
}

export function estimateFare({ vehicleType, destination, distanceKm, pickupHour }: FareInput) {
  const type = vehicleType.toLowerCase() as VehicleType;
  const vehicle = VEHICLES[type];
  if (!vehicle) {
    return { error: `Unknown vehicle type "${vehicleType}". Use one of: ${VEHICLE_TYPES.join(', ')}.` };
  }

  const km = distanceKm ?? (destination ? DISTANCES_FROM_AIRPORT_KM[destination.toLowerCase()] : undefined);
  if (km === undefined || km <= 0) {
    return {
      error: `Unknown distance for "${destination ?? ''}". Ask the customer for the distance in km.`,
      knownDestinations: Object.keys(DISTANCES_FROM_AIRPORT_KM),
    };
  }

  const isNight = pickupHour !== undefined && (pickupHour >= 22 || pickupHour < 6);
  const subtotal = vehicle.baseFareLkr + vehicle.perKmLkr * km;
  const total = Math.round((isNight ? subtotal * (1 + NIGHT_SURCHARGE) : subtotal) / 100) * 100;

  return {
    vehicle: vehicle.label,
    maxPassengers: vehicle.maxPassengers,
    maxSuitcases: vehicle.maxSuitcases,
    distanceKm: km,
    nightSurchargeApplied: isNight,
    estimatedFareLkr: total,
    note: 'Estimate only. The final price is confirmed at booking.',
  };
}

// Mock flight data. "FA" is a made-up airline code.
const FLIGHTS: Record<string, { from: string; scheduled: string; status: string; estimated: string }> = {
  FA101: { from: 'Dubai', scheduled: '08:40', status: 'Landed', estimated: '08:32' },
  FA245: { from: 'Singapore', scheduled: '13:15', status: 'Delayed', estimated: '13:55' },
  FA318: { from: 'Chennai', scheduled: '19:05', status: 'On time', estimated: '19:05' },
};

export function getFlightStatus({ flightNumber }: { flightNumber: string }) {
  const key = flightNumber.replace(/\s+/g, '').toUpperCase();
  const flight = FLIGHTS[key];
  if (!flight) return { error: `No flight found for "${flightNumber}".` };
  return { flightNumber: key, ...flight, timezone: 'local airport time' };
}

// Refund bands from knowledge-base-docs/05-cancellations-and-refunds.txt:
//   - More than 24 hours before pickup: free cancellation, full refund.
//   - Between 24 hours and 6 hours before pickup: 50% of the fare is refunded.
//   - Less than 6 hours before pickup: no refund.
// Exactly 24 hours and exactly 6 hours fall in the 50% band ("more than 24" and
// "less than 6" exclude them). Code applies the thresholds so the model does not have to.

const SRI_LANKA_OFFSET = '+05:30';
// ISO 8601 date and time, e.g. "2025-06-10T14:00" or "2025-06-10T14:00:00+05:30".
const ISO_TIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})?$/;

// Parse an ISO time. A time without an offset is read as Sri Lanka local time.
function parseLocalTime(value: string): Date | undefined {
  const text = value.trim();
  if (!ISO_TIME.test(text)) return undefined;
  const withOffset = /(Z|[+-]\d{2}:\d{2})$/.test(text) ? text : text + SRI_LANKA_OFFSET;
  const date = new Date(withOffset.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export interface RefundInput {
  pickupTime: string;
  cancellationTime?: string; // defaults to now
}

export function calculateRefund({ pickupTime, cancellationTime }: RefundInput, now: Date = new Date()) {
  const pickup = parseLocalTime(pickupTime);
  if (!pickup) {
    return { error: `Invalid pickupTime "${pickupTime}". Use ISO 8601, e.g. "2025-06-10T14:00" (Sri Lanka time).` };
  }
  const cancelledAt = cancellationTime === undefined ? now : parseLocalTime(cancellationTime);
  if (!cancelledAt) {
    return {
      error: `Invalid cancellationTime "${cancellationTime}". Use ISO 8601, e.g. "2025-06-09T18:00" (Sri Lanka time).`,
    };
  }

  const hours = (pickup.getTime() - cancelledAt.getTime()) / 3_600_000;
  if (hours < 0) {
    return {
      error:
        'The cancellation time is after the pickup time. The refund bands only cover cancellations before pickup. ' +
        'A customer who does not arrive is a no-show and the full fare is charged.',
    };
  }

  const [refundPercent, band, note] =
    hours > 24
      ? [100, 'More than 24 hours before pickup', 'Free cancellation, full refund.']
      : hours >= 6
        ? [50, 'Between 24 hours and 6 hours before pickup', '50% of the fare is refunded.']
        : [0, 'Less than 6 hours before pickup', 'No refund.'];

  return {
    hoursBeforePickup: Math.round(hours * 10_000) / 10_000, // 4 decimals: 1 second never rounds onto a threshold
    refundPercent,
    band,
    note:
      `${note} If Palmway Transfers cancels, or the flight is cancelled or diverted, ` +
      'other rules apply (see the cancellations policy).',
  };
}
