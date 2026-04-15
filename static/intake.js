const API_BASE = window.APP_ROOT || "";
const form = document.getElementById("idea-form");
const formStatus = document.getElementById("form-status");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  formStatus.textContent = "Submitting...";

  const formData = new FormData(form);
  const response = await fetch(API_BASE + "/api/ideas", {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    formStatus.textContent = data.error || "Submission failed. Please try again.";
    return;
  }

  form.reset();
  formStatus.textContent = "Idea submitted. Redirecting to idea board...";
  setTimeout(() => {
    window.location.href = API_BASE + "/board";
  }, 700);
});
