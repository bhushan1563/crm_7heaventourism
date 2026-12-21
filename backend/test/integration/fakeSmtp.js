import net from 'node:net';

// A tiny fake SMTP server: records who each message was addressed to (and its body), so tests can prove an email really goes
// out over SMTP to the right person - without sending anything anywhere.
export const startFakeSmtp = (received) =>
  new Promise((resolve) => {
    const server = net.createServer((socket) => {
      let data = false;
      let buffer = '';
      let current = { to: [], body: '' };
      socket.write('220 fake ESMTP\r\n');
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        while (buffer.length) {
          if (data) {
            // The end-of-message marker can arrive split across two network chunks, so look for it in everything
            // received so far for this message, not just in the latest chunk.
            current.body += buffer;
            buffer = '';
            const end = ('\r\n' + current.body).indexOf('\r\n.\r\n');
            if (end === -1) return;
            const marker = end; // position inside ('\r\n' + body)
            const full = '\r\n' + current.body;
            current.body = full.slice(2, marker);
            buffer = full.slice(marker + 5);
            data = false;
            current.body = current.body.replace(/=\r\n/g, '').replace(/=([0-9A-F]{2})/g, (m, hex) => String.fromCharCode(parseInt(hex, 16))); // quoted-printable -> plain text
            received.push(current);
            current = { to: [], body: '' };
            socket.write('250 queued\r\n');
            continue;
          }
          const nl = buffer.indexOf('\r\n');
          if (nl === -1) return;
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 2);
          if (/^(EHLO|HELO)/i.test(line)) socket.write('250 hello\r\n');
          else if (/^RCPT TO/i.test(line)) { current.to.push(line.match(/<(.+)>/)[1]); socket.write('250 ok\r\n'); }
          else if (/^DATA/i.test(line)) { data = true; socket.write('354 go\r\n'); }
          else if (/^QUIT/i.test(line)) { socket.write('221 bye\r\n'); socket.end(); }
          else socket.write('250 ok\r\n');
        }
      });
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
