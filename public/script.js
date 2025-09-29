// public/script.js
// Handles voice button, microphone capture, and communication with backend

const voiceBtn = document.getElementById("voiceBtn");
const responseDiv = document.getElementById("response");
const activityList = document.getElementById("activityList");
const loadingSpinner = document.getElementById("loadingSpinner");
const darkToggle = document.getElementById("darkToggle");
const shareLinkedIn = document.getElementById("shareLinkedIn");
let mediaRecorder,
  audioChunks = [];

// Dark mode toggle
darkToggle.addEventListener("click", () => {
  if (document.body.style.background === "#212121") {
    document.body.style.background = "#f4f4f4";
    document.body.style.color = "#222";
  } else {
    document.body.style.background = "#212121";
    document.body.style.color = "#fff";
  }
});

// LinkedIn share button
shareLinkedIn.addEventListener("click", () => {
  const url = encodeURIComponent(window.location.href);
  const text = encodeURIComponent(
    "Check out this AI-powered voice dashboard demo! Built with Node.js, Express, MongoDB, OpenAI GPT & Whisper, and Material Design. Future of web apps!"
  );
  window.open(
    `https://www.linkedin.com/sharing/share-offsite/?url=${url}&summary=${text}`
  );
});

voiceBtn.addEventListener("click", async () => {
  responseDiv.innerHTML = "<span style='color:#3f51b5'>Listening...</span>";
  loadingSpinner.style.display = "inline-block";
  // Request microphone access
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  mediaRecorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
  audioChunks = [];

  mediaRecorder.ondataavailable = (e) => {
    audioChunks.push(e.data);
  };

  mediaRecorder.onstop = async () => {
    const audioBlob = new Blob(audioChunks, { type: "audio/webm" });
    const formData = new FormData();
    formData.append("audio", audioBlob, "voice.webm");
    responseDiv.innerHTML = "<span style='color:#3f51b5'>Processing...</span>";
    loadingSpinner.style.display = "inline-block";
    // Generate or reuse session ID
    if (!window.voiceSessionId) {
      window.voiceSessionId =
        Math.random().toString(36).substring(2) + Date.now();
    }
    const res = await fetch("/api/voice", {
      method: "POST",
      body: formData,
      headers: {
        "x-session-id": window.voiceSessionId,
      },
    });
    const data = await res.json();
    loadingSpinner.style.display = "none";
    if (data.error) {
      responseDiv.innerHTML =
        "<span style='color:red'>Error: " + data.error + "</span>";
    } else {
      // Show transcript, system response, and user details if present
      let details = "";
      if (Array.isArray(data.result) && data.result.length > 0) {
        details =
          '<br><table border="1" cellpadding="6" style="border-collapse:collapse; margin-top:10px;">';
        details += "<tr><th>First Name</th><th>Last Name</th><th>Age</th></tr>";
        data.result.forEach((u) => {
          details += `<tr><td>${u.firstName || ""}</td><td>${
            u.lastName || ""
          }</td><td>${u.age || ""}</td></tr>`;
        });
        details += "</table>";
      } else if (
        data.result &&
        typeof data.result === "object" &&
        data.result.firstName
      ) {
        details = `<br>User Details:<br><table border="1" cellpadding="6" style="border-collapse:collapse; margin-top:10px;"><tr><th>First Name</th><th>Last Name</th><th>Age</th></tr><tr><td>${
          data.result.firstName || ""
        }</td><td>${data.result.lastName || ""}</td><td>${
          data.result.age || ""
        }</td></tr></table>`;
      }
      responseDiv.innerHTML = `You said: ${data.transcript}<br><br>System: ${data.speakBack}${details}`;
      // Optionally speak back
      if (window.speechSynthesis) {
        const utter = new SpeechSynthesisUtterance(data.speakBack);
        window.speechSynthesis.speak(utter);
      }
      // Add to activity panel
      const li = document.createElement("li");
      li.innerHTML = `<b>${data.transcript}</b> <span style='color:#3f51b5'>→</span> ${data.speakBack}`;
      activityList.prepend(li);
      // Limit to last 10 activities
      while (activityList.children.length > 10)
        activityList.removeChild(activityList.lastChild);
    }
  };

  mediaRecorder.start();
  // Stop recording after 5 seconds
  setTimeout(() => {
    mediaRecorder.stop();
    stream.getTracks().forEach((track) => track.stop());
  }, 5000);
});

// Comments:
// - Click the mic button, speak your command (e.g., "Add user John Doe john@example.com").
// - System will process and respond below.
// - You can replace the voice icon or adjust recording duration as needed.
