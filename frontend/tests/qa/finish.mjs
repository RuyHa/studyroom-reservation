try {
  if (suite === 'auth') await checkAuth()
  else await transactions()
  console.log('PASS',suite)
} catch (e) {
  console.log('STOP',step,e.name,e.checkName,e.stack?.split('\n').filter(s=>s.includes(' at ')).slice(-3).map(s=>s.match(/:\d+:\d+/)?.[0]))
} finally {
  server.close()
}
