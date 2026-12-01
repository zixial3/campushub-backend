import { Router } from 'express';
import {
  getUserReservations,
  patchCancelReservation,
  patchConfirmReservation,
  postReservation,
} from '../controllers/reservation.controller';
import { asyncHandler } from '../middleware/asyncHandler';
import {
  authenticate,
  requireBodyUserIsSelfOrAdmin,
  requireReservationOwnerOrAdmin,
  requireRole,
  requireSelfOrAdmin,
} from '../middleware/auth';

// Paths are relative to the /api/v1 server URL and match docs/openapi.yaml verbatim.
// Every reservation route requires a bearer token (spec: security bearerAuth);
// the second middleware is that route's authorization rule.
export const reservationRouter: Router = Router();

reservationRouter.post(
  '/reservations',
  authenticate,
  requireBodyUserIsSelfOrAdmin,
  asyncHandler(postReservation),
);
reservationRouter.get(
  '/reservations/user/:userId',
  authenticate,
  requireSelfOrAdmin,
  asyncHandler(getUserReservations),
);
reservationRouter.patch(
  '/reservations/:id/confirm',
  authenticate,
  requireRole('admin'),
  asyncHandler(patchConfirmReservation),
);
reservationRouter.patch(
  '/reservations/:id/cancel',
  authenticate,
  asyncHandler(requireReservationOwnerOrAdmin),
  asyncHandler(patchCancelReservation),
);
