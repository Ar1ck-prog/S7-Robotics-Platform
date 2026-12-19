import * as React from 'react';

/**
 * The tablet page itself is static (public/tablet/index.html, plain ES5) so it runs on old Android tablets.
 * This route only catches /tablet without the trailing slash (dev server, old links) and sends it there.
 */
export default function TabletPage() {
  React.useEffect(() => {
    window.location.replace('/tablet/');
  }, []);
  return null;
}
