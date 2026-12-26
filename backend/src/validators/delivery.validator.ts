import { z } from 'zod';

export const updateDeliveryRateSchema = z.object({
  homeDeliveryPrice: z
    .number({ invalid_type_error: 'Home delivery price must be a number' })
    .nonnegative('Home delivery price cannot be negative')
    .max(1_000_000, 'Home delivery price is too large'),
  deskDeliveryPrice: z
    .number({ invalid_type_error: 'Desk delivery price must be a number' })
    .nonnegative('Desk delivery price cannot be negative')
    .max(1_000_000, 'Desk delivery price is too large'),
});

export type UpdateDeliveryRateInput = z.infer<typeof updateDeliveryRateSchema>;
