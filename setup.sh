#!/bin/bash
set -e

echo ""
echo "╔══════════════════════════════════════════════════════════════╗"
echo "║          Yard Sale Finder — First-Time Setup                ║"
echo "╚══════════════════════════════════════════════════════════════╝"
echo ""

# Check Node.js
if ! command -v node &> /dev/null; then
  echo "❌ Node.js is not installed."
  echo "   Download and install from: https://nodejs.org (LTS version recommended)"
  exit 1
fi

NODE_VERSION=$(node -v | cut -d'.' -f1 | sed 's/v//')
if [ "$NODE_VERSION" -lt 18 ]; then
  echo "❌ Node.js 18+ is required. You have $(node -v)."
  echo "   Please update from: https://nodejs.org"
  exit 1
fi

echo "✅ Node.js $(node -v) detected"
echo ""

# Install backend dependencies
echo "📦 Installing backend dependencies..."
cd "$(dirname "$0")/backend"
npm install
echo ""

# Install frontend dependencies
echo "📦 Installing frontend dependencies..."
cd "../frontend"
npm install
echo ""

echo "╔══════════════════════════════════════════════════════════════╗"
echo "║  Setup complete! To start the app:                          ║"
echo "║                                                              ║"
echo "║  Terminal 1 (backend):                                       ║"
echo "║    cd backend && npm run dev                                 ║"
echo "║                                                              ║"
echo "║  Terminal 2 (frontend):                                      ║"
echo "║    cd frontend && npm start                                  ║"
echo "║                                                              ║"
echo "║  Then open: http://localhost:4200                            ║"
echo "║                                                              ║"
echo "║  Optional — EstateSales.net API key (free):                  ║"
echo "║    1. Sign up at: https://www.estatesales.net                ║"
echo "║    2. Get API key from Account > Company > API Keys          ║"
echo "║    3. Create backend/.env with: ESTATESALES_API_KEY=yourkey  ║"
echo "╚══════════════════════════════════════════════════════════════╝"
echo ""
