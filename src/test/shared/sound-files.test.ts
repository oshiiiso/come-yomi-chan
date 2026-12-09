import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  allocateSoundFileName,
  collectReferencedSoundFiles,
  collectReferencedSoundFilesFromApp,
  formatMissingReferencedSoundsDetail,
  formatMissingReferencedSoundsMessage,
  listReferencedSoundPlaces,
} from '../../shared/sound-files';

test('取り込み名は元のファイル名を優先する', () => {
  assert.equal(allocateSoundFileName('Cat Paws.mp3', 'mp3'), 'Cat Paws.mp3');
});

test('同名があっても上書き用に同じ名前を返す', () => {
  assert.equal(allocateSoundFileName('cat.mp3', 'mp3'), 'cat.mp3');
});

test('危険なパスはタイムスタンプ名に落とす', () => {
  const name = allocateSoundFileName('../x.mp3', 'mp3');
  assert.match(name, /^[a-z0-9]+\.mp3$/i);
});

test('参照中の効果音だけ集める', () => {
  const keep = collectReferencedSoundFiles({
    giftChimeSound: { kind: 'file', fileName: 'common.mp3' },
    commentSound: { kind: 'template', id: 'default' },
    giftChimeByGiftId: {
      '1': { kind: 'file', fileName: 'rose.wav' },
      '2': { kind: 'template', id: 'gift' },
    },
    giftChimeDiamondBands: [
      {
        minDiamonds: 1,
        maxDiamonds: 10,
        sound: { kind: 'file', fileName: 'band.ogg' },
        volume: 100,
      },
    ],
    eventSound: {
      follow: { kind: 'file', fileName: 'follow.mp3' },
      share: { kind: 'template', id: 'default' },
      superFan: { kind: 'template', id: 'default' },
      envelope: { kind: 'template', id: 'default' },
      portal: { kind: 'template', id: 'default' },
      like: { kind: 'template', id: 'default' },
      member: { kind: 'template', id: 'default' },
    },
  });
  assert.deepEqual([...keep].sort(), ['band.ogg', 'common.mp3', 'follow.mp3', 'rose.wav']);
});

test('保存済みプロファイルの効果音も残す', () => {
  const keep = collectReferencedSoundFilesFromApp({
    giftChimeSound: { kind: 'template', id: 'gift' },
    commentSound: { kind: 'template', id: 'default' },
    configProfiles: [
      {
        id: 'p1',
        name: '配信用',
        config: {
          giftChimeByGiftId: {
            '9': { kind: 'file', fileName: 'profile-only.mp3' },
          },
          eventSound: {
            follow: { kind: 'file', fileName: 'follow-profile.wav' },
          },
        },
      },
    ],
  });
  assert.equal(keep.has('profile-only.mp3'), true);
  assert.equal(keep.has('follow-profile.wav'), true);
});

test('欠損効果音はタブと枠が分かる', () => {
  const places = listReferencedSoundPlaces({
    commentSound: { kind: 'file', fileName: 'comment-miss.mp3' },
    giftChimeSound: { kind: 'file', fileName: 'common-miss.mp3' },
    giftChimeDiamondBands: [
      {
        minDiamonds: 1,
        maxDiamonds: 10,
        sound: { kind: 'file', fileName: 'band-miss.ogg' },
        volume: 100,
      },
      {
        minDiamonds: 100,
        maxDiamonds: null,
        sound: { kind: 'file', fileName: 'band-high-miss.ogg' },
        volume: 100,
      },
    ],
    giftChimeByGiftId: {
      '5655': { kind: 'file', fileName: 'rose-miss.wav' },
      '999': { kind: 'file', fileName: 'unknown-miss.wav' },
    },
    cachedTestGifts: [{ id: '5655', name: 'ローズ' }],
    eventSound: {
      follow: { kind: 'file', fileName: 'follow-miss.mp3' },
      share: { kind: 'template', id: 'default' },
      superFan: { kind: 'template', id: 'default' },
      envelope: { kind: 'template', id: 'default' },
      portal: { kind: 'template', id: 'default' },
      like: { kind: 'template', id: 'default' },
      member: { kind: 'template', id: 'default' },
    },
  });
  const byName = Object.fromEntries(places.map((item) => [item.fileName, item.places]));
  assert.deepEqual(byName['comment-miss.mp3'], ['コメントタブのコメント音']);
  assert.deepEqual(byName['common-miss.mp3'], ['ギフトタブの共通の音']);
  assert.deepEqual(byName['band-miss.ogg'], ['ギフトタブのダイヤ帯（1〜10）']);
  assert.deepEqual(byName['band-high-miss.ogg'], ['ギフトタブのダイヤ帯（100以上）']);
  assert.deepEqual(byName['rose-miss.wav'], ['ギフトタブの「ローズ」']);
  assert.deepEqual(byName['unknown-miss.wav'], ['ギフトタブの個別音（ID 999）']);
  assert.deepEqual(byName['follow-miss.mp3'], ['イベントタブのフォロー']);

  const detail = formatMissingReferencedSoundsDetail(places);
  assert.match(detail, /・コメントタブのコメント音「comment-miss\.mp3」/);
  assert.match(detail, /・ギフトタブの「ローズ」「rose-miss\.wav」/);
  assert.match(detail, /・イベントタブのフォロー「follow-miss\.mp3」/);

  const message = formatMissingReferencedSoundsMessage(places);
  assert.match(message, /アプリ内フォルダにありません/);
  assert.match(message, /ファイル名だけ/);
  assert.match(message, /・コメントタブのコメント音「comment-miss\.mp3」/);
  assert.match(message, /もう一度選んでください/);
});
