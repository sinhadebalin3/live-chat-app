// --- Web and WebSocket Server for TempChat ---

// Import necessary modules
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');
const url = require('url');

// Create an Express app, which will handle serving the HTML file
const app = express();
// Create an HTTP server from the Express app. This is needed to run both a web server and a WebSocket server on the same port.
const server = http.createServer(app);
// Create a WebSocket server and attach it to the HTTP server
const wss = new WebSocket.Server({ server });

// The port the server will run on. Replit will manage this automatically.
const PORT = 3000;

// This tells the server to serve the frontend.html file when someone visits the main URL of your site.
app.get('/', (req, res) => {
    // path.join ensures the file path works on any operating system.
    res.sendFile(path.join(__dirname, 'frontend.html'));
});

// --- WebSocket Logic (Handles the real-time chat) ---

// Map to store chat rooms: { roomId -> Set of clients }
const rooms = new Map();
const MAX_MEMBERS = 20;

/**
 * Broadcasts a message to all clients in a specific room.
 * @param {string} roomId - The ID of the room.
 * @param {string} message - The message to send (as a JSON string).
 * @param {WebSocket} [excludeClient] - (Optional) A client to exclude from the broadcast.
 */
function broadcast(roomId, message, excludeClient) {
    const room = rooms.get(roomId);
    if (room) {
        room.forEach(client => {
            if (client !== excludeClient && client.readyState === WebSocket.OPEN) {
                client.send(message);
            }
        });
    }
}

// This code runs every time a new user connects to the WebSocket.
wss.on('connection', (ws, req) => {
    // Get the room and name from the connection URL (e.g., /?room=abc&name=John)
    const parameters = new url.URL(req.url, `http://${req.headers.host}`).searchParams;
    const roomId = parameters.get('room');
    const userName = parameters.get('name');

    if (!roomId || !userName) {
        ws.close(); // Invalid connection, close it.
        return;
    }

    // --- NEW: Heartbeat Setup for this client ---
    // This property will be used to track if the connection is alive.
    ws.isAlive = true;
    // When a 'pong' message is received, we know the client is still connected.
    ws.on('pong', () => {
        ws.isAlive = true;
    });
    // --- End of Heartbeat Setup ---


    // Create the room if it doesn't exist
    if (!rooms.has(roomId)) {
        rooms.set(roomId, new Set());
    }

    const room = rooms.get(roomId);

    // Check if the room is full
    if (room.size >= MAX_MEMBERS) {
        ws.send(JSON.stringify({ type: 'error', content: 'room_full' }));
        ws.close();
        return;
    }

    // Add the new user to the room
    room.add(ws);

    // Announce that the user has joined
    const joinMessage = JSON.stringify({
        type: 'system',
        text: `${userName} has joined the room.`
    });
    broadcast(roomId, joinMessage, ws);

    // Handle incoming messages from this user
    ws.on('message', (message) => {
        // When a message is received, broadcast it to everyone in the same room.
        broadcast(roomId, message.toString(), null);
    });

    // Handle user disconnection
    ws.on('close', () => {
        room.delete(ws); // Remove user from the room
        const leaveMessage = JSON.stringify({
            type: 'system',
            text: `${userName} has left the room.`
        });
        broadcast(roomId, leaveMessage);
        // If the room is now empty, delete it
        if (room.size === 0) {
            rooms.delete(roomId);
            console.log(`Room ${roomId} is now empty and has been closed.`);
        }
    });

    console.log(`Client '${userName}' connected to room '${roomId}'. Total clients in room: ${room.size}`);
});


// --- NEW: Heartbeat/Ping-Pong Mechanism ---
// This interval will run every 30 seconds to check for dead connections.
const interval = setInterval(() => {
    wss.clients.forEach(ws => {
        // If a client hasn't responded to the last ping, terminate its connection.
        if (ws.isAlive === false) {
            return ws.terminate();
        }

        // Assume the connection is dead until we get a pong back.
        ws.isAlive = false;
        // Send a ping to the client. The client's browser will automatically send a pong back.
        ws.ping();
    });
}, 30000); // 30000 milliseconds = 30 seconds

// When the entire server is closed, we need to stop the interval.
wss.on('close', () => {
    clearInterval(interval);
});
// --- End of Heartbeat Mechanism ---


// Start the server, making it listen for connections.
server.listen(PORT, () => {
    console.log(`Server is listening on http://localhost:${PORT}`);
});

