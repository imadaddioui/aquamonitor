(function () {
  const es = new EventSource('/api/stream');
  es.addEventListener('measurement', () => refreshDashboard());

  async function refreshDashboard() {
    const res = await fetch('/api/dashboard?aquariumId=A01&range=24h', { credentials: 'include' });
    if (!res.ok) return;
    const data = await res.json();
    const demoBadge = document.getElementById('demo-badge');
    if (demoBadge && data.runtime?.simulationMode) {
      demoBadge.classList.remove('d-none');
    }
  }

  refreshDashboard();
})();
