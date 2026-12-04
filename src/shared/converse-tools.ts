// Tool descriptions for the Converse API (TAXI_TOOLS is used by steps 03 and 06,
// REFUND_TOOL by step 06 only).
// The model reads the name, description, and JSON schema to decide when to call a
// tool and what arguments to send. Your code runs the tool and returns the result.

import type { Tool } from '@aws-sdk/client-bedrock-runtime';
import z from 'zod';
import { calculateRefund, estimateFare, getFlightStatus, VEHICLE_TYPES } from './taxi-tools.js';

export const TAXI_TOOLS: Tool[] = [
  {
    toolSpec: {
      name: 'estimate_fare',
      description:
        'Estimate the fare in LKR for an airport transfer from Bandaranaike International Airport (CMB). ' +
        'Needs a vehicle type and either a destination name or a distance in km.',
      inputSchema: {
        json: {
          type: 'object',
          properties: {
            vehicleType: { type: 'string', enum: [...VEHICLE_TYPES], description: 'mini, sedan or van' },
            destination: { type: 'string', description: 'Destination town, e.g. "Kandy" or "Galle"' },
            distanceKm: { type: 'number', description: 'Road distance in km, if the destination is not known' },
            pickupHour: { type: 'integer', description: 'Pickup hour in local time, 0-23 (night surcharge applies 22-5)' },
          },
          required: ['vehicleType'],
        },
      },
    },
  },
  {
    toolSpec: {
      name: 'get_flight_status',
      description: 'Look up the live arrival status of a flight landing at CMB, e.g. "FA101".',
      inputSchema: {
        json: {
          type: 'object',
          properties: { flightNumber: { type: 'string', description: 'Flight number, e.g. "FA 245"' } },
          required: ['flightNumber'],
        },
      },
    },
  },
];

export const REFUND_TOOL: Tool = {
  toolSpec: {
    name: 'calculate_refund',
    description:
      'Calculate the refund for cancelling a booking, using the exact hours between the cancellation and the pickup. ' +
      'Times are ISO 8601 in Sri Lanka local time, e.g. "2025-06-10T14:00". ' +
      'Leave out cancellationTime to cancel now.',
    inputSchema: {
      json: {
        type: 'object',
        properties: {
          pickupTime: { type: 'string', description: 'Pickup date and time, e.g. "2025-06-10T14:00"' },
          cancellationTime: {
            type: 'string',
            description: 'When the customer cancels, e.g. "2025-06-09T18:00". Defaults to now.',
          },
        },
        required: ['pickupTime'],
      },
    },
  },
};

// The JSON schemas above guide the model, but nothing forces it to follow them.
// These zod schemas check the input before it reaches the business logic.
const FareInputSchema = z.object({
  vehicleType: z.string(),
  destination: z.string().optional(),
  distanceKm: z.number().optional(),
  pickupHour: z.number().int().min(0).max(23).optional(),
});
const FlightInputSchema = z.object({ flightNumber: z.string() });
const RefundInputSchema = z.object({
  pickupTime: z.string().min(1),
  cancellationTime: z.string().min(1).optional(),
});

// Turn zod issues into one short message the model can read and act on.
function invalidInput(name: string, error: z.ZodError) {
  const problems = error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`);
  return { error: `Invalid input for ${name}. ${problems.join('; ')}` };
}

// Run a taxi tool by name. Returns an object the model can read as JSON.
// Bad input returns an error object instead of throwing, so the model can retry or ask the customer.
export function runTaxiTool(name: string, input: unknown): Record<string, unknown> {
  switch (name) {
    case 'estimate_fare': {
      const parsed = FareInputSchema.safeParse(input);
      return parsed.success ? estimateFare(parsed.data) : invalidInput(name, parsed.error);
    }
    case 'get_flight_status': {
      const parsed = FlightInputSchema.safeParse(input);
      return parsed.success ? getFlightStatus(parsed.data) : invalidInput(name, parsed.error);
    }
    case 'calculate_refund': {
      const parsed = RefundInputSchema.safeParse(input);
      return parsed.success ? calculateRefund(parsed.data) : invalidInput(name, parsed.error);
    }
    default:
      return { error: `Unknown tool: ${name}` };
  }
}
