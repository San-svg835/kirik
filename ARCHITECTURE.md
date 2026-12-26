# Krikbuzz Live — System Architecture

## 1. Overview

Krikbuzz Live is a full-stack cricket match-centre application that combines simulated ball-by-ball match updates, real-time score delivery, fan engagement, and AI-powered cricket insights.

The application follows a client-server architecture. The React frontend communicates with a Node.js and Express backend through REST APIs and WebSockets. MongoDB provides persistent storage for application and match data.

Google Gemini powers AI-generated ball-by-ball commentary and the Ask Match assistant. The application's stored match data remains the authoritative source for match information.

## 2. Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | React 18, Vite, Tailwind CSS |
| Backend | Node.js, Express.js |
| Database | MongoDB Atlas, Mongoose |
| Real-time Communication | WebSockets |
| Authentication | JWT, bcryptjs |
| AI Integration | Google Gemini API |
| Frontend Deployment | Vercel |
| Backend Deployment | Render |

## 3. System Components
## System Architecture Diagram

![Krikbuzz Live System Architecture](docs/architecture.png)

### 3.1 Frontend

The frontend is developed using React and Vite.

Its responsibilities include:

- Rendering the live match centre and scorecards.
- Displaying ball-by-ball updates and match statistics.
- Providing fan prediction and interaction features.
- Displaying AI-generated commentary.
- Providing the Ask Match conversational interface.
- Communicating with the backend through REST APIs and WebSockets.

The frontend manages the presentation and user interaction, while the backend handles application logic and authoritative match data.

### 3.2 Backend

The backend uses Node.js and Express.js.

Its responsibilities include:

- Processing REST API requests.
- Managing authentication and user authorization.
- Handling match and prediction operations.
- Coordinating match simulator execution.
- Managing WebSocket connections.
- Interacting with MongoDB through Mongoose.
- Coordinating AI service requests.

The backend acts as the central application layer connecting the frontend, database, simulator, and AI provider.

### 3.3 Database

MongoDB Atlas is used as the persistent data store, with Mongoose handling database models and operations.

The database maintains application information such as:

- User accounts and authentication details.
- Match information and persisted match state.
- Ball-by-ball match events.
- Fan predictions and related records.
- Other application-specific data.

Persistent storage allows the application to recover match progress after backend restarts.

## 4. Match Simulation and Real-Time Updates

The match simulator generates ball-by-ball events and updates the corresponding match state.

The workflow is as follows:

1. The simulator reads the current persisted match state.
2. It generates the next ball event.
3. Match statistics, including runs, wickets, and overs, are updated.
4. The updated state is persisted in MongoDB.
5. A real-time event is published through the WebSocket server.
6. Connected clients receive the update and refresh the displayed match information.

### Persistence and Recovery

Match state is persisted in MongoDB to prevent progress from being lost when the backend restarts.

On startup, the simulator retrieves the previously stored match state and resumes from the recovered ball sequence.

This allows the simulation to continue from its saved progress rather than restarting from the beginning.

## 5. AI Integration Architecture

Krikbuzz Live integrates Google Gemini through a backend AI service layer.

The AI integration supports two primary features.

### 5.1 AI Ball-by-Ball Commentary

- The simulator produces structured cricket event information.
- Relevant match context is supplied to the AI service.
- Gemini generates contextual commentary.
- Generated commentary is verified before being delivered to the application.
- Commentary is associated with the corresponding match event.

### 5.2 Ask Match Assistant

- Users submit cricket-related questions through the assistant interface.
- The backend retrieves relevant match context.
- The AI service generates a response using the available match information.
- The response is verified before being returned to the frontend.

### AI Design Considerations

- AI-generated commentary is not treated as the authoritative source of match statistics.
- Match information is obtained from the application's stored match state.
- AI responses undergo verification before being presented.
- AI integration is separated from the core match simulation logic.

## 6. Authentication and Authorization

Krikbuzz Live uses JSON Web Tokens (JWT) for authentication and bcryptjs for password hashing.

The authentication workflow consists of:

1. A user submits login credentials.
2. The backend validates the credentials.
3. Password hashes are compared using bcryptjs.
4. A JWT is generated after successful authentication.
5. Protected backend routes validate the token.
6. Role-based authorization restricts administrative operations.

### Admin Account Provisioning

Admin accounts are created through a dedicated seed script rather than public registration.

The provisioning process:

- Reads `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` from environment variables.
- Creates an admin account if one does not already exist.
- Hashes the password using bcryptjs before storing it.
- Updates the existing account's credentials and admin role when the configured email already exists.

The seed script is intended for controlled account provisioning, not public admin registration.

## 7. API and WebSocket Communication

The application uses two communication mechanisms.

### REST APIs

REST endpoints handle operations such as:

- Authentication and user management.
- Match information retrieval.
- Prediction submission and retrieval.
- AI assistant requests.
- Other application operations.

Detailed endpoint documentation is maintained separately in [`docs/API.md`](docs/API.md).

### WebSockets

WebSockets provide real-time communication between the backend and connected frontend clients.

They deliver match updates without requiring repeated polling requests, allowing the match centre to reflect simulation changes in real time.

## 8. Deployment Architecture

The application is deployed using separate frontend and backend services.

| Service | Purpose |
|---|---|
| Vercel | Hosts the React frontend. |
| Render | Hosts the backend API, simulator, and WebSocket server. |
| MongoDB Atlas | Provides persistent database storage. |
| Google Gemini API | Provides AI-generated responses and commentary. |

### Progressive Web App (PWA)

Krikbuzz Live supports installation on compatible devices and browsers, allowing users to launch the application from their home screen or desktop app launcher.

The installation experience uses the browser's PWA capabilities.

### Deployment Configuration

The frontend uses environment variables to identify the backend API and WebSocket URLs.

The backend uses environment variables for database connectivity, authentication, CORS, and AI provider configuration.

Sensitive configuration values are maintained in deployment environment settings and are not committed to the public repository.

### Hosting Considerations

The backend currently uses Render's free hosting tier, which may spin down after inactivity. Initial requests after inactivity can experience a wake-up delay.

The simulator resumes from persisted match state after a backend restart.

## 9. Security Considerations

The application incorporates the following security measures:

- Password hashing using bcryptjs.
- JWT-based authentication.
- Role-based authorization for protected operations.
- Environment variables for sensitive configuration.
- Backend validation of protected requests.
- CORS configuration for frontend-backend communication.
- Separation of administrative provisioning from public registration.

API keys, database credentials, and production secrets are excluded from the public repository.

## 10. Design Decisions and Trade-offs

| Decision | Reason |
|---|---|
| React with Vite | Provides a component-based frontend and a fast development workflow. |
| Express backend | Keeps API and application logic in a lightweight server-side framework. |
| MongoDB | Supports flexible storage of match state and event-oriented data. |
| WebSockets | Enables real-time match updates without continuous polling. |
| Persistent simulator state | Allows match simulation to recover after backend restarts. |
| Gemini integration through a service layer | Separates AI provider communication from core match simulation logic. |
| Separate frontend and backend deployment | Allows independent deployment and configuration of each application layer. |

## 11. Future Improvements

Potential improvements include:

- Dedicated background job processing for simulation and AI tasks.
- More extensive automated integration and end-to-end testing.
- Improved monitoring and observability.
- Additional AI model evaluation and response-quality checks.
- Scalable real-time event distribution for larger concurrent audiences.

---

## Project Links

- **Repository:** https://github.com/San-svg835/kirik
- **Live Application:** https://krikbuzz-phi.vercel.app/
- **Backend:** https://krikbuzz-8k6g.onrender.com
- **API Documentation:** [docs/API.md](docs/API.md)
