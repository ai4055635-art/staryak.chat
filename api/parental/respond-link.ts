import {
  ApiRequestLike,
  ApiResponseLike,
  handleRespondParentToken,
} from '../../server/parentalService';

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  await handleRespondParentToken(req, res);
}
