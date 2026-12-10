import express from 'express';
import { calendar, compare, createAlert, deleteAlert, history, listAlerts, search } from '../controllers/flightCheckController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';
import { flightCheckLimiter } from '../middleware/rateLimit.js';

const router = express.Router();

router.use(protect);
router.use(flightCheckLimiter);

// A search is a POST (the query is too big for a URL), so - same convention as the hotel finder's POST /find -
// it asks for canCreate, not canRead; only looking at what is already saved (history, the alert list) reads.
router.post('/search', checkRights('flight_check', 'canCreate'), search);
router.post('/compare', checkRights('flight_check', 'canCreate'), compare);
router.post('/calendar', checkRights('flight_check', 'canCreate'), calendar);
router.get('/history', checkRights('flight_check', 'canRead'), history);

router.get('/alerts', checkRights('flight_check', 'canRead'), listAlerts);
router.post('/alerts', checkRights('flight_check', 'canCreate'), createAlert);
// No rights tag: any signed-in user may delete their own alert (not shared/team data); the flight-check
// service only deletes it when the id belongs to the caller's own user id (see flightCheckController.js).
router.delete('/alerts/:id', deleteAlert);

export default router;
