const untrusted = new URLSearchParams(window.location.search).get("q") || "";
document.body.innerHTML = untrusted;
