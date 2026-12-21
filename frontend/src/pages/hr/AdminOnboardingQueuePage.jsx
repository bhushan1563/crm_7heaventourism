import { AdminQueue } from './HrOnboardingPage';

/** Its own route (/hr/onboarding) so the pending-verification queue is reachable without being what the Admin's
 * Dashboard shows by default - see HrOnboardingPage.jsx. */
export const AdminOnboardingQueuePage = AdminQueue;

export default AdminOnboardingQueuePage;
