# Network Configuration, Port Binding & Security Guide

**Project:** Computing Resource Allocation & Utilization Orchestration System (CRO)  
**Team:** Team 10  

---

## 1. Port Architecture

| Port | Service | Bound Interface | Access Scope | Description |
| :--- | :--- | :--- | :--- | :--- |
| **8000** | FastAPI Application Server | `0.0.0.0` (All interfaces) | Private LAN (Clients) | Serves REST APIs (`/api/*`), WebSocket hub (`/ws/events`), OpenAPI docs (`/docs`). |
| **5173** | Vite React Web App | `0.0.0.0` (All interfaces) | Private LAN (Clients) | Client and Server graphical user interface. |
| **5432** | PostgreSQL Database | `127.0.0.1` (Localhost ONLY) | Server Laptop ONLY | Authoritative database. **Strictly never exposed to client laptops or public network.** |

---

## 2. Windows Defender Firewall Configuration

If remote client laptops cannot connect to the server laptop, open the Windows Firewall for ports 8000 and 5173 on the **Private Network Profile**:

### Open Ports via PowerShell (Run as Administrator on Server Laptop):
```powershell
New-NetFirewallRule -DisplayName "CRO Backend Server (Port 8000)" -Direction Inbound -LocalPort 8000 -Protocol TCP -Action Allow -Profile Private
New-NetFirewallRule -DisplayName "CRO Frontend Web (Port 5173)" -Direction Inbound -LocalPort 5173 -Protocol TCP -Action Allow -Profile Private
```

---

## 3. Ubuntu Linux UFW Firewall Configuration

If the server laptop runs Ubuntu 24.04 LTS:
```bash
sudo ufw allow in on eth0 to any port 8000 proto tcp
sudo ufw allow in on wlan0 to any port 8000 proto tcp
sudo ufw allow in on eth0 to any port 5173 proto tcp
sudo ufw allow in on wlan0 to any port 5173 proto tcp
```

---

## 4. Cross-Origin Resource Sharing (CORS) Security

The backend server in `backend/app/core/config.py` is configured to allow requests originating from:
- `http://localhost:5173`
- `http://127.0.0.1:5173`
- Dynamic LAN IP origins (e.g. `http://192.168.x.x:5173`)
- Authorization headers (`Bearer <token>`) and WebSockets are enabled across origins on the private subnet.

---

## 5. Network Health Verification

To verify that the server is reachable from a client laptop:
```bash
# From Client Laptop:
curl http://<SERVER_LAN_IP>:8000/api/system/network
```
**Expected JSON Response:**
```json
{
  "server_ip": "192.168.29.184",
  "api_url": "http://192.168.29.184:8000/api",
  "ws_url": "ws://192.168.29.184:8000/ws/events",
  "frontend_url": "http://192.168.29.184:5173"
}
```
