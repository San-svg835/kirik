# 🏏 Krikbuzz Live

### Every ball matters. Every insight counts.

**Krikbuzz Live** is an AI-powered, real-time cricket match centre that brings together ball-by-ball match simulation, live score updates, fan engagement and intelligent cricket insights in one platform.

<p align="center">
  <a href="https://krikbuzz-phi.vercel.app/"><strong>🚀 LIVE APPLICATION</strong></a>
  &nbsp; | &nbsp;
  <a href="https://github.com/San-svg835/kirik"><strong>GITHUB REPOSITORY</strong></a>
</p>

---

## Overview

Traditional cricket scorecards tell fans what happened. Krikbuzz Live aims to make following a match more interactive by combining a continuously running ball-by-ball simulation with real-time updates and AI-powered match intelligence.

Fans can follow match progress, participate through predictions, receive AI-generated commentary and ask questions about the ongoing match.

The platform combines real-time technology with AI to create a more engaging cricket experience.

## Key Features

### 🏏 Real-Time Match Centre
- Ball-by-ball cricket match simulation.
- Live score and match-state updates.
- Real-time communication using WebSockets.
- Persistent match state and recovery after backend restarts.
- Match statistics and live match information.

### 🤝 Fan Engagement
- Fan-submitted match predictions.
- Over-by-over prediction experience.
- Prediction scoring and leaderboard.
- Interactive match chat.
- Favourite teams and players.

### 🤖 AI-Powered Cricket Intelligence

**AI Ball Commentary**
- Generates commentary based on actual simulated match events.
- Uses current match context to produce relevant cricket commentary.
- Processes generated responses before displaying them.

**Ask Match**
- AI-powered assistant for questions about the ongoing match.
- Uses available live match context to generate relevant answers.
- Helps fans understand scores, match situations and player performances.

### 📊 Match Insights & Management
- Team and player profiles.
- Tournament information and standings.
- Match discovery and filtering.
- Administrative dashboard for platform management.

 ## 📲 Install Krikbuzz Live

Krikbuzz Live can be installed as an app on supported devices and browsers.

1. Open the [Krikbuzz Live website](https://krikbuzz-phi.vercel.app/).
2. **Desktop:** Click the install icon in the browser's address bar, or select **Install Krikbuzz Live** from the browser menu.
3. **Android:** Open the website in Chrome, tap the three-dot menu, and select **Install app** or **Add to Home screen**.
4. **iOS:** Open the website in Safari, tap **Share**, select **Add to Home Screen**, and confirm.

Once installed, Krikbuzz Live can be launched from your device's home screen or app launcher.

## AI Integration

Krikbuzz Live integrates Google Gemini into its match experience.

| AI Component | Purpose |
|---|---|
| AI Ball Commentary | Generates event-aware commentary during match simulation. |
| Ask Match | Answers user questions using available match context. |

### AI Architecture

The backend uses a provider-based AI service architecture, allowing supported providers to be configured through environment variables.

AI-generated responses are processed and verified by the application before being presented to users.

**AI usage disclosure:** Google Gemini is used at runtime for AI commentary and Ask Match responses. AI-generated content is not treated as authoritative match data. The underlying simulator and stored match state remain the source of match information.

## Technology Stack

| Component | Technologies |
|---|---|
| Frontend | React 18, Vite, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas, Mongoose |
| Real-time communication | WebSockets (`ws`) |
| Authentication | JWT, bcryptjs |
| AI integration | Google Gemini, provider-based AI services |
| Frontend deployment | Vercel |
| Backend deployment | Render |

## System Architecture

Krikbuzz Live follows a client-server architecture.

1. The React frontend provides the match-centre interface and fan interactions.
2. The Express backend handles authentication, APIs and application services.
3. The match simulator generates ball-by-ball events.
4. MongoDB stores application data and persistent match state.
5. WebSockets distribute real-time updates to connected clients.
6. The AI service uses match context to generate commentary and answer user questions.

For the architecture diagram, data model and design trade-offs, see **[ARCHITECTURE.md](ARCHITECTURE.md)**.

## API & WebSocket Documentation

Krikbuzz Live exposes REST APIs and WebSocket endpoints for authentication, match simulation, real-time score updates, fan predictions, AI interactions and administration.

For the complete list of endpoints, HTTP methods, access requirements, request formats and WebSocket events, refer to **[API Documentation](docs/API.md)**.

## Live Deployment

| Component | Deployment |
|---|---|
| Frontend | [Vercel Application](https://krikbuzz-phi.vercel.app/) |
| Backend | [Render API](https://krikbuzz-8k6g.onrender.com) |
| Database | MongoDB Atlas |

### Deployment Availability Note

The backend is hosted on Render's free tier. After a period of inactivity, the service may enter a sleep state.

The first request after inactivity may take approximately one minute while the backend wakes up. Please allow the application time to reconnect and load match data.

The simulator uses persisted match state to support recovery after backend restarts. Live updates and AI features depend on the backend and their respective services being operational.

## Verification & Testing

The project includes testing utilities and verification for application behaviour.

- Backend automated test suite.
- Frontend production build verification.
- WebSocket load-testing utility.
- API and WebSocket endpoint documentation.
- Deployed backend health endpoint.

## Project Structure

```text
krikbuzz/
│
├── client/                 # React frontend
│   ├── src/
│   ├── public/
│   └── package.json
│
├── server/                 # Node.js backend
│   ├── src/
│   │   ├── config/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── services/
│   │   └── scripts/
│   └── package.json
│
├── docs/
│   └── API.md
│
├── .env.example
├── .gitignore
├── ARCHITECTURE.md
└── README.md
```

## Running Locally

### Prerequisites
- Node.js and npm
- MongoDB connection string
- Gemini API key for Gemini-powered features

### 1. Clone the repository

```bash
git clone https://github.com/San-svg835/kirik.git
cd kirik
```

### 2. Install dependencies

```bash
npm install --prefix server
npm install --prefix client
```

### 3. Configure environment variables

Create a local `.env` file using `.env.example` as a reference.

Configure the required database, authentication, admin and AI provider variables.

For frontend development, configure `VITE_API_URL` and `VITE_WS_URL` in the frontend build environment.

Never commit actual credentials or API keys.

### 4. Create the admin account
npm run seed:admin --prefix server

### 5. Start the backend

cd server
npm run dev

### 6. Start the frontend

In a separate terminal:
cd client
npm run dev


The local application is available at:
http://localhost:5173

The backend runs at:

http://localhost:5000

## Security

- Passwords are hashed before storage.
- JWT-based authentication protects restricted operations.
- Environment variables are used for sensitive configuration.
- API access is configured using allowed frontend origins.
- Chat includes rate limiting and moderation.


## Documentation

- [Architecture & Design Decisions](ARCHITECTURE.md)
- [API & WebSocket Documentation](docs/API.md)
- [Environment Variable Template](.env.example)
- [x] **Phase 13 (bonus)**: Wicket push notifications, installable PWA with offline scorecard, voice Ask the Match
- [ ] **Final Deployment**: Pending UI updates
