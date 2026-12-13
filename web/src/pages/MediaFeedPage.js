import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { resolveMediaUrl } from '../api/client';
import * as mediaApi from '../api/media';
import * as orgApi from '../api/org';
import { useCachedQuery } from '../hooks/useCachedQuery';
import { ListSkeleton } from '../ui/ListSkeleton';
import { AppDialog } from '../ui/AppDialog';
function errorMessage(err, fallback) {
    const msg = err
        ?.response?.data?.message;
    return Array.isArray(msg) ? msg.join(', ') : msg?.toString() || fallback;
}
/** Org media feed — every scrim/stream screenshot and clip uploaded by a
 * teammate, filterable by uploader. Mirrors mobile's MediaFeedScreen. */
export function MediaFeedPage() {
    const [viewer, setViewer] = useState(null);
    const [uploaderId, setUploaderId] = useState(null);
    const { data: org } = useCachedQuery('org:me', orgApi.getMyOrg);
    const members = org?.members ?? [];
    const { data: postsData, error: postsError, loading, } = useCachedQuery(`media:${uploaderId ?? 'all'}`, () => mediaApi.listMedia(uploaderId ?? undefined));
    const posts = postsData ?? [];
    const error = postsError && !postsData
        ? errorMessage(postsError, 'Could not load media')
        : null;
    return (_jsxs(_Fragment, { children: [_jsx("div", { className: "topbar", children: _jsxs("div", { children: [_jsx("h1", { children: "Media" }), _jsx("p", { children: "Scrim and stream screenshots/clips uploaded by the team." })] }) }), _jsxs("div", { className: "content", children: [_jsxs("div", { className: "field media-filter-field", children: [_jsx("label", { htmlFor: "media-uploader-filter", children: "Filter by member" }), _jsxs("select", { id: "media-uploader-filter", name: "uploader", className: "brand-select", value: uploaderId ?? '', onChange: (e) => setUploaderId(e.target.value ? e.target.value : null), children: [_jsx("option", { value: "", children: "All" }), members.map((m) => (_jsx("option", { value: m.userId, children: m.name }, m.userId)))] })] }), error ? _jsx("p", { className: "error", children: error }) : null, loading ? (_jsx(ListSkeleton, { rows: 4 })) : (_jsxs("div", { className: "media-grid", children: [posts.map((post) => {
                                const url = resolveMediaUrl(post.url) ?? '';
                                return (_jsxs("button", { type: "button", className: "media-card", onClick: () => setViewer(post), children: [post.type === 'IMAGE' ? (_jsx("img", { src: url, alt: post.caption ?? 'Upload', className: "media-thumb" })) : (_jsx("div", { className: "media-thumb media-thumb-video", children: "\u25B6" })), _jsxs("div", { className: "media-card-meta", children: [_jsx("strong", { children: post.uploaderName }), post.caption ? (_jsx("span", { className: "media-caption", children: post.caption })) : null, _jsx("span", { className: "muted", children: new Date(post.createdAt).toLocaleString() })] })] }, post.id));
                            }), posts.length === 0 ? (_jsx("p", { className: "muted", children: "No uploads yet." })) : null] }))] }), viewer ? (_jsxs(AppDialog, { open: true, wide: true, title: viewer.uploaderName, onClose: () => setViewer(null), children: [viewer.type === 'IMAGE' ? (_jsx("img", { src: resolveMediaUrl(viewer.url) ?? '', alt: viewer.caption ?? 'Upload', className: "media-viewer-image" })) : (_jsx("video", { src: resolveMediaUrl(viewer.url) ?? '', controls: true, autoPlay: true, className: "media-viewer-video" })), _jsx("p", { children: _jsx(Link, { to: `/members/${viewer.uploaderId}`, className: "member-name-link", children: viewer.uploaderName }) }), viewer.caption ? _jsx("p", { children: viewer.caption }) : null, _jsx("p", { className: "muted", children: new Date(viewer.createdAt).toLocaleString() })] })) : null] }));
}
