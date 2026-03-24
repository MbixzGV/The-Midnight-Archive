#!/usr/bin/env bash
# deploy.sh — Deploy en VPS Chile SA-EAST
# Uso: bash deploy.sh
# Pre-requisitos: Node 18+, PM2, Nginx, Let's Encrypt

set -euo pipefail

echo "🌙 The Midnight Archive — deploy"

# ── Variables ──────────────────────────────────────────────────────────────
DOMAIN="${DOMAIN:-tu-dominio.cl}"
VPS_IP="${MEDIASOUP_ANNOUNCED_IP:-$(curl -s ifconfig.me)}"

# ── Instalar dependencias ──────────────────────────────────────────────────
echo "📦 Instalando dependencias..."
npm install

# ── Build backend ──────────────────────────────────────────────────────────
echo "🔨 Build backend..."
cd apps/server
npm run build
cd ../..

# ── Build frontend ─────────────────────────────────────────────────────────
echo "🔨 Build frontend..."
cd apps/web
npm run build
cd ../..

# ── UFW firewall ───────────────────────────────────────────────────────────
echo "🔥 Configurando firewall..."
sudo ufw allow 22/tcp    # SSH
sudo ufw allow 80/tcp    # HTTP
sudo ufw allow 443/tcp   # HTTPS
sudo ufw allow 3478/tcp  # TURN TCP
sudo ufw allow 3478/udp  # TURN UDP
sudo ufw allow 10000:10100/udp  # Mediasoup SFU UDP
sudo ufw allow 10000:10100/tcp  # Mediasoup SFU TCP fallback
sudo ufw --force enable
echo "✅ Firewall configurado"

# ── Nginx ──────────────────────────────────────────────────────────────────
echo "🌐 Configurando Nginx..."
sudo cp nginx.conf /etc/nginx/sites-available/midnight-archive
# Reemplazar dominio placeholder
sudo sed -i "s/tu-dominio.cl/$DOMAIN/g" /etc/nginx/sites-available/midnight-archive
sudo ln -sf /etc/nginx/sites-available/midnight-archive /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
echo "✅ Nginx configurado para $DOMAIN"

# ── Let's Encrypt ──────────────────────────────────────────────────────────
if [ ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
  echo "🔐 Obteniendo certificado SSL..."
  sudo certbot --nginx -d "$DOMAIN" -d "www.$DOMAIN" --non-interactive --agree-tos -m "admin@$DOMAIN"
fi

# ── PM2 ────────────────────────────────────────────────────────────────────
echo "⚙️  Iniciando con PM2..."
MEDIASOUP_ANNOUNCED_IP="$VPS_IP" pm2 start ecosystem.config.js --env production
pm2 save
pm2 startup

echo ""
echo "✅ Deploy completado"
echo "   Frontend: https://$DOMAIN"
echo "   Backend:  http://127.0.0.1:3000"
echo "   SFU IP:   $VPS_IP"
echo ""
echo "📋 Comandos útiles:"
echo "   pm2 status         — ver procesos"
echo "   pm2 logs           — ver logs"
echo "   pm2 restart all    — reiniciar"
