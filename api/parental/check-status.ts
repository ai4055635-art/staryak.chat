import {
  ApiRequestLike,
  ApiResponseLike,
  handleCheckConsentStatus,
} from '../../server/parentalService';

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  await handleCheckConsentStatus(req, res);
}
