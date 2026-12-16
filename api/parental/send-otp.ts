import {
  ApiRequestLike,
  ApiResponseLike,
  handleSendParentalOtp,
} from '../../server/parentalService';

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  await handleSendParentalOtp(req, res);
}
