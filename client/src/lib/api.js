/** JSON call to the server with the session cookie. A network failure gives status 0. */
export async function api(method, url, body) {
    try {
        const r = await fetch(url, {
            method, credentials: 'same-origin',
            headers: body !== undefined ? { 'content-type': 'application/json' } : {},
            body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        let data = null;
        try {
            data = await r.json();
        }
        catch { /* empty body */ }
        return { status: r.status, data };
    }
    catch {
        return { status: 0, data: null };
    }
}
