import { describe, expect, it } from 'vitest';
import { adMediaCandidates } from './adReferralMedia';

describe('capa de anúncio', () => {
  it('usa thumbnail como imagem mesmo quando o anúncio possui vídeo', () => {
    expect(adMediaCandidates({ thumbnail_url: 'cover.jpg', video_url: 'ad.mp4' })[0]).toEqual({ url: 'cover.jpg', type: 'image' });
  });
  it('prioriza capa preservada e mantém alternativas quando uma URL falha', () => {
    expect(adMediaCandidates({ persisted_media_url: 'saved.jpg', persisted_media_type: 'image', thumbnail_url: 'cover.jpg', image_url: 'image.jpg', video_url: 'ad.mp4' })).toEqual([
      { url: 'saved.jpg', type: 'image' }, { url: 'cover.jpg', type: 'image' },
      { url: 'image.jpg', type: 'image' }, { url: 'ad.mp4', type: 'video' },
    ]);
  });
  it('prefere a capa ao vídeo preservado', () => {
    expect(adMediaCandidates({ persisted_media_url: 'saved.mp4', persisted_media_type: 'video', thumbnail_url: 'cover.jpg' })[0]).toEqual({ url: 'cover.jpg', type: 'image' });
  });
});