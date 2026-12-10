export type ReferralMedia = {
  persisted_media_url?: string | null;
  persisted_media_type?: string | null;
  thumbnail_url?: string | null;
  image_url?: string | null;
  video_url?: string | null;
};

export function adMediaCandidates(referral: ReferralMedia) {
  const candidates: Array<{ url: string; type: 'image' | 'video' }> = [];
  const add = (url: string | null | undefined, type: 'image' | 'video') => {
    if (url && !candidates.some(candidate => candidate.url === url)) candidates.push({ url, type });
  };
  if (referral.persisted_media_type !== 'video') add(referral.persisted_media_url, 'image');
  add(referral.thumbnail_url, 'image');
  add(referral.image_url, 'image');
  if (referral.persisted_media_type === 'video') add(referral.persisted_media_url, 'video');
  add(referral.video_url, 'video');
  return candidates;
}