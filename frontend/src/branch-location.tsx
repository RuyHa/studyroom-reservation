import { useState } from 'react'
import type { Branch } from './contract'
import { mapLinks } from './model'

type Location = Pick<Branch, 'address' | 'lat' | 'lng' | 'name'>

export function BranchLocation({ address, lat, lng, name }: Location) {
  const links = mapLinks(lat, lng)
  const [attempt, retry] = useState(0)

  return (
    <section className="branch-location" aria-label={name + ' 위치'}>
      <p>{address}</p>
      {links ? (
        <>
          <small>
            위도 {lat} · 경도 {lng}
          </small>
          <iframe
            key={attempt}
            title={name + ' 위치 지도'}
            loading="lazy"
            referrerPolicy="no-referrer"
            allow="geolocation 'none'; camera 'none'; microphone 'none'"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            {...{ credentialless: '' }}
            src={links.embed}
          />
          {/* A cross-origin iframe can fire load even on failure. Keep recovery outside it. */}
          <div className="map-actions">
            <a
              href={links.google}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              aria-label="Google 지도에서 보기 (새 탭)"
            >
              Google 지도에서 보기 <span aria-hidden="true">↗</span>
            </a>
            <button type="button" onClick={() => retry((value) => value + 1)}>
              지도 새로고침
            </button>
          </div>
        </>
      ) : (
        <small>지점 좌표가 없어 지도에 표시할 수 없습니다.</small>
      )}
    </section>
  )
}
