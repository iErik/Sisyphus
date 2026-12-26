import { Link } from '@tanstack/react-router';

export function NotFoundPage() {
  return (
    <>
      <h1 className="font-semibold">Page not found</h1>
      <p className="text-muted">
        Nothing is at this address.{' '}
        <Link to="/" className="text-primary underline">
          Go to the start page
        </Link>
      </p>
    </>
  );
}
