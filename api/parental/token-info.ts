import {
  ApiRequestLike,
  ApiResponseLike,
  handleGetParentTokenInfo,
} from '../../server/parentalService';

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  await handleGetParentTokenInfo(req, res);
}
