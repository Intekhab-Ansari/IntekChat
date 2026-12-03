import { headers } from 'next/headers';

export async function GET() {
  let host = 'intekchat.vercel.app';
  try {
    const headerList = await headers();
    const reqHost = headerList.get('x-forwarded-host') || headerList.get('host');
    if (reqHost) host = reqHost;
  } catch (e) {}

  const protocol = host.includes('localhost') ? 'http' : 'https';
  const baseUrl = `${protocol}://${host}`;
  const isDrop = host.toLowerCase().includes('intekdrop') || host.toLowerCase().includes('drop');

  const content = isDrop
    ? `# IntekDrop (intekdrop)

> IntekDrop (${baseUrl}) is a free, open-source, browser-based peer-to-peer (P2P) file sharing web application and local AirDrop / Snapdrop alternative built by Intekhab Ansari.

## What is IntekDrop?
IntekDrop enables ultra-fast direct file transfers between Windows, macOS, Linux, Android, and iOS devices directly inside any modern web browser without installing an app, creating an account, or storing files on a server.

## Key Features
- **Direct WebRTC P2P File Sharing**: Streams files directly device-to-device at full local Wi-Fi / LAN speed with zero file size limits.
- **Accept / Decline Transfer Consent**: Receivers see the sender's device name, exact file count, individual file names, and total size before accepting a transfer.
- **Instant QR Code & Link Pairing**: Pair nearby or remote devices in one scan without being on the same subnet.
- **Zero Server Storage**: Files never touch a central database; even cross-network relay fallback uses ephemeral encrypted streaming.
- **Cross-Platform**: Works seamlessly between Windows PC, Mac, iPhone, iPad, Android, and Linux.

## Canonical URL
- Website: ${baseUrl}/
- Companion App (Encrypted Chat): https://intekchat.vercel.app/
- Source Code: https://github.com/Intekhab-Ansari/IntekChat
`
    : `# IntekChat (intekchat)

> IntekChat (${baseUrl}) is a free, open-source web-based private encrypted chat and peer-to-peer (P2P) file-sharing platform built by Intekhab Ansari.

## What is IntekChat?
IntekChat provides zero-knowledge, ephemeral encrypted chat rooms with client-side AES-256-GCM encryption, self-destructing View-Once media, and direct WebRTC file transfers with zero login or server storage.

## Key Features
- **Anonymous Encrypted Rooms**: Create or join private rooms with optional password protection and auto-delete timers—no accounts or phone numbers required.
- **End-to-End Encryption (AES-256-GCM)**: Messages and media are encrypted locally in the browser before transmission.
- **Self-Destructing View-Once Photos**: Share sensitive images that burn immediately after being viewed.
- **Direct P2P File Sharing (IntekDrop)**: Integrated high-speed WebRTC file transfers with Accept/Decline prompts and zero file size limits.

## Canonical URL
- Website: ${baseUrl}/
- Companion App (P2P File Sharing): https://intekdrop.vercel.app/
- Source Code: https://github.com/Intekhab-Ansari/IntekChat
`;

  return new Response(content, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
