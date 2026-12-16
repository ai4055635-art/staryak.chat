import {
  ApiRequestLike,
  ApiResponseLike,
  handleVerifyParentalOtp,
} from '../../server/parentalService';

export default async function handler(req: ApiRequestLike, res: ApiResponseLike) {
  await handleVerifyParentalOtp(req, res);
}
