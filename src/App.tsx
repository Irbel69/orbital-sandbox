export function App() {
  return (
    <main
      style={{
        fontFamily: 'system-ui, sans-serif',
        color: '#e6e8ef',
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
      }}
    >
      <div style={{ textAlign: 'center' }}>
        <h1>Orbital Sandbox</h1>
        <p>A 3D Newtonian gravity sandbox, under construction.</p>
        <p>
          <a href="./legacy/" style={{ color: '#7aa2ff' }}>
            Play the original 2D simulator (2022)
          </a>
        </p>
      </div>
    </main>
  );
}
