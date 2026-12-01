#!/usr/bin/env python3
"""Back up one device configuration. Credentials arrive on stdin, never on argv."""
import json
import sys


def fail(message):
    json.dump({"ok": False, "error": str(message)[:500], "config": ""}, sys.stdout)
    sys.exit(0)


def clean(exc, secrets):
    text = f"{type(exc).__name__}: {exc}"
    for secret in secrets:
        if secret:
            text = text.replace(str(secret), "***")
    return text[:500]


def axis(host, username, password, sock, secrets):
    try:
        import paramiko
    except Exception:
        return fail("Netmiko is not installed")
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    text = ""
    connect = {
        "username": username,
        "password": password,
        "timeout": 20,
        "allow_agent": False,
        "look_for_keys": False,
    }
    if sock is not None:
        connect["sock"] = sock
    try:
        client.connect(host, **connect)
        for command in ("param list", "show configuration"):
            try:
                _stdin, stdout, _stderr = client.exec_command(command, timeout=30)
                chunk = stdout.read().decode("utf-8", "replace")
                if chunk.strip():
                    text = chunk
                    break
            except Exception:
                continue
    except Exception as exc:
        return fail(clean(exc, secrets))
    finally:
        client.close()
    if not text.strip():
        return fail("Axis returned an empty configuration")
    json.dump({"ok": True, "error": "", "config": text}, sys.stdout)


def open_jump(req, password, secrets):
    host = str(req.get("jump_host") or "").strip()
    if not host:
        return None, None
    user = str(req.get("jump_user") or req.get("username") or "").strip()
    jump_password = str(req.get("jump_password") or "") or password
    if jump_password:
        secrets.append(jump_password)
    if not user or not jump_password:
        fail("Jump host username and password are required")
    try:
        import paramiko
    except Exception:
        fail("Netmiko is not installed")
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    target = str(req.get("host") or "")
    try:
        client.connect(
            host,
            username=user,
            password=jump_password,
            timeout=20,
            allow_agent=False,
            look_for_keys=False,
        )
        channel = client.get_transport().open_channel("direct-tcpip", (target, 22), ("127.0.0.1", 0))
    except Exception as exc:
        try:
            client.close()
        except Exception:
            pass
        fail(clean(exc, secrets))
    return client, channel


def main():
    try:
        req = json.load(sys.stdin)
    except Exception:
        return fail("invalid backup request")
    device_type = str(req.get("device_type") or "")
    host = str(req.get("host") or "")
    username = str(req.get("username") or "")
    password = str(req.get("password") or "")
    secret = str(req.get("secret") or "")
    command = str(req.get("command") or "show running-config")
    secrets = [password, secret]
    if not host or not username or not password:
        return fail("username and password are required")
    jump, channel = open_jump(req, password, secrets)
    try:
        if device_type == "axis":
            return axis(host, username, password, channel, secrets)
        try:
            from netmiko import ConnectHandler
        except Exception:
            return fail("Netmiko is not installed")
        params = {
            "device_type": device_type,
            "host": host,
            "username": username,
            "password": password,
            "conn_timeout": 20,
            "auth_timeout": 20,
            "banner_timeout": 20,
            "fast_cli": False,
        }
        if secret:
            params["secret"] = secret
        if channel is not None:
            params["sock"] = channel
        try:
            conn = ConnectHandler(**params)
            try:
                if secret and (device_type.startswith("cisco") or device_type == "arista_eos"):
                    conn.enable()
                output = conn.send_command(command, read_timeout=60)
            finally:
                conn.disconnect()
        except Exception as exc:
            return fail(clean(exc, secrets))
        json.dump({"ok": True, "error": "", "config": output or ""}, sys.stdout)
    finally:
        if jump is not None:
            try:
                jump.close()
            except Exception:
                pass


if __name__ == "__main__":
    main()
