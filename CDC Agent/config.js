/**
 * Where the agent's API lives: the shared CDC backend, or on this computer a
 * backend on port 3001 (scripts/agent-dev-server.js there serves both).
 */
(function () {
  'use strict';
  var host = window.location.hostname;
  var local = host === 'localhost' || host === '127.0.0.1';
  window.AgentConfig = {
    api: (local ? 'http://' + host + ':3001' : 'https://cdcapi.onrender.com') + '/api/agent'
  };
})();
