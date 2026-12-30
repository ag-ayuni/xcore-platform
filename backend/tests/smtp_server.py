"""A small scripted mail server for the tests: real sockets, real TLS, and any refusal a test asks for."""

from __future__ import annotations

import base64
import datetime
import ipaddress
import socket
import ssl
import threading

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec


def make_certificate(folder, name="localhost"):
    """A self-signed certificate; returns the path of the PEM file (key and certificate)."""
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, name)])
    now = datetime.datetime.now(datetime.UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(1)
        .not_valid_before(now - datetime.timedelta(days=1))
        .not_valid_after(now + datetime.timedelta(days=2))
        .add_extension(x509.SubjectAlternativeName([x509.DNSName(name), x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False)
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), True)
        .sign(key, hashes.SHA256())
    )
    path = folder / "mail.pem"
    path.write_bytes(
        key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
        + cert.public_bytes(serialization.Encoding.PEM)
    )
    return path


class SmtpServer:
    """``answers`` replaces an answer: {"AUTH": "535 …", "RCPT": …, "greeting": …}. ``silent`` never greets."""

    def __init__(self, pem=None, *, tls="starttls", answers=None, user="hub@company.test", password="S3cret pass", silent=False):
        self.pem, self.tls, self.answers, self.user, self.password, self.silent = pem, tls, answers or {}, user, password, silent
        self.messages: list[dict] = []
        self.connections = 0
        self.encrypted_logins: list[bool] = []
        self.sock = socket.create_server(("127.0.0.1", 0))
        self.port = self.sock.getsockname()[1]

    def __enter__(self):
        threading.Thread(target=self._serve, daemon=True).start()
        return self

    def __exit__(self, *exc):
        self.sock.shutdown(socket.SHUT_RDWR)
        self.sock.close()

    def _serve(self):
        while True:
            try:
                conn, _ = self.sock.accept()
            except OSError:
                return
            self.connections += 1
            threading.Thread(target=self._talk, args=(conn,), daemon=True).start()

    def _wrap(self, conn):
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(self.pem)
        return ctx.wrap_socket(conn, server_side=True)

    def _talk(self, conn):
        try:
            self._session(conn)
        except OSError, ValueError:  # a client that speaks TLS to a plain server
            pass
        finally:
            conn.close()

    def _session(self, conn):
        encrypted = False
        if self.silent:
            conn.recv(1)
            return
        if self.tls == "ssl":
            conn, encrypted = self._wrap(conn), True
        f = conn.makefile("rwb")

        def say(text):
            f.write(text.encode() + b"\r\n")
            f.flush()

        say(self.answers.get("greeting", "220 mail.company.test ESMTP ready"))
        mail = {}
        while line := f.readline():
            verb = line.decode().strip()
            word = verb.split(" ")[0].split(":")[0].upper()
            if word in self.answers:
                say(self.answers[word])
            elif word == "EHLO":
                say("250-mail.company.test")
                if self.tls == "starttls" and not encrypted:
                    say("250-STARTTLS")
                say("250 AUTH PLAIN" if self.tls != "no-auth" else "250 HELP")
            elif word == "STARTTLS":
                say("220 go")
                conn, encrypted = self._wrap(conn), True
                f = conn.makefile("rwb")
            elif word == "AUTH":
                self.encrypted_logins.append(encrypted)
                _, user, password = base64.b64decode(verb.split(" ")[2]).decode().split("\0")
                ok = (user, password) == (self.user, self.password)
                say("235 welcome" if ok else f"535 5.7.8 wrong credentials for {user} / {password}")
            elif word == "MAIL":
                mail = {"from": verb}
                say("250 ok")
            elif word == "RCPT":
                mail["to"] = verb
                say("250 ok")
            elif word == "DATA":
                say("354 go")
                body = b""
                while not body.endswith(b"\r\n.\r\n"):
                    body += f.readline()
                self.messages.append(mail | {"data": body})
                say(self.answers.get("message", "250 queued as 42"))
            elif word == "QUIT":
                say("221 bye")
                return
            else:
                say("250 ok")
