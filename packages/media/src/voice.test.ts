import { expect, it } from 'vitest';
import { drawn, voiceTrouble } from './voice';

it('writes signs that ffmpeg would take for a command', () => {
  expect(drawn("It's 100% clear")).toBe("It's 100\\% clear");
  expect(drawn('a\\b')).toBe('a\\\\b');
});

it('says what a voice that fails means for the user', () => {
  const lost =
    '    raise ClientConnectorDNSError(req.connection_key, exc) from exc\naiohttp.client_exceptions.ClientConnectorDNSError: Cannot connect to host speech.platform.bing.com:443 ssl:<ssl.SSLContext object at 0x1> [getaddrinfo failed]';
  expect(voiceTrouble(lost, 'Hello')).toContain('Check your internet connection');
  expect(voiceTrouble('[WinError 10051] A socket operation was attempted', 'Hello')).toContain(
    'can’t be reached',
  );
  expect(voiceTrouble('edge_tts.exceptions.NoAudioReceived: No audio', 'Hm')).toContain('“Hm”');
  expect(voiceTrouble('aiohttp.client_exceptions.WSServerHandshakeError: 403', 'Hello')).toContain(
    'refused',
  );
  expect(voiceTrouble('[WinError 2] The system cannot find the file', 'Hello')).toBeNull();
});
