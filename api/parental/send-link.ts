import {
  ApiRequestLike,
  ApiResponseLike,
  handleSendParentConsentLink,
} from '../../server/parentalService';

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  await handleSendParentConsentLink(req, res);
}
