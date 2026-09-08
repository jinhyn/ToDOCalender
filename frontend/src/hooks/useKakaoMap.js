import { useState, useEffect, useRef, useCallback } from 'react';
import { loadKakaoMapSdk } from '../services/kakaoSdk';

const KAKAO_MAP_APP_KEY = import.meta.env.VITE_KAKAO_APP_KEY;

export function useKakaoMap(popupVisible, initialTaskData) {
  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerInstanceRef = useRef(null);

  const [isMapSdkLoaded, setIsMapSdkLoaded] = useState(false);
  const [mapSdkError, setMapSdkError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [currentSelectedLocation, setCurrentSelectedLocation] = useState(null);
  const [currentLocationName, setCurrentLocationName] = useState('');
  const [searchResults, setSearchResults] = useState([]);

  const initialLocation = initialTaskData?.location;
  const initialLocationName = initialTaskData?.locationName || '';
  const initialLat = initialLocation?.lat ?? null;
  const initialLng = initialLocation?.lng ?? null;

  useEffect(() => {
    if (initialLat !== null && initialLng !== null) {
      setCurrentSelectedLocation({ lat: initialLat, lng: initialLng });
      setCurrentLocationName(initialLocationName);
    } else {
      setCurrentSelectedLocation(null);
      setCurrentLocationName('');
    }
  }, [initialLat, initialLng, initialLocationName]);

  useEffect(() => {
    if (!KAKAO_MAP_APP_KEY) {
      setMapSdkError('카카오 JavaScript 키가 설정되지 않아 지도를 사용할 수 없습니다.');
      return;
    }

    let cancelled = false;
    setIsMapSdkLoaded(false);
    setMapSdkError('');
    loadKakaoMapSdk(KAKAO_MAP_APP_KEY)
      .then(() => window.kakao.maps.load(() => {
        if (!cancelled) setIsMapSdkLoaded(true);
      }))
      .catch((error) => {
        if (cancelled) return;
        console.error('카카오 맵 SDK 로드 실패', error);
        setMapSdkError('지도를 불러오지 못했습니다. 네트워크를 확인한 뒤 다시 시도해주세요.');
      });
    return () => { cancelled = true; };
  }, [loadAttempt]);

  const initializeMap = useCallback(() => {
    if (!mapRef.current || !window.kakao || !window.kakao.maps) return;

    const initialMapCenter = currentSelectedLocation
      ? new window.kakao.maps.LatLng(currentSelectedLocation.lat, currentSelectedLocation.lng)
      : new window.kakao.maps.LatLng(37.566826, 126.9786567);

    mapInstanceRef.current = new window.kakao.maps.Map(mapRef.current, {
      center: initialMapCenter,
      level: 3,
    });

    markerInstanceRef.current = new window.kakao.maps.Marker({
      position: initialMapCenter,
    });

    if (currentSelectedLocation) {
      markerInstanceRef.current.setMap(mapInstanceRef.current);
    }
  }, [currentSelectedLocation]);

  useEffect(() => {
    if (popupVisible && isMapSdkLoaded && mapRef.current && !mapInstanceRef.current) {
      initializeMap();
    }

    if (mapInstanceRef.current && currentSelectedLocation) {
      const locPosition = new window.kakao.maps.LatLng(
        currentSelectedLocation.lat,
        currentSelectedLocation.lng,
      );
      mapInstanceRef.current.setCenter(locPosition);
      if (markerInstanceRef.current) {
        markerInstanceRef.current.setPosition(locPosition);
        markerInstanceRef.current.setMap(mapInstanceRef.current);
      }
    } else if (mapInstanceRef.current && !currentSelectedLocation && markerInstanceRef.current) {
      markerInstanceRef.current.setMap(null);
    }
  }, [popupVisible, isMapSdkLoaded, currentSelectedLocation, initializeMap]);

  const searchLocationSuggestions = useCallback((keyword) => {
    if (!isMapSdkLoaded || !window.kakao?.maps?.services || !keyword.trim()) {
      setSearchResults([]);
      return;
    }

    const ps = new window.kakao.maps.services.Places();
    ps.keywordSearch(keyword.trim(), (data, status) => {
      if (status === window.kakao.maps.services.Status.OK) {
        setSearchResults(data.slice(0, 8));
      } else {
        setSearchResults([]);
      }
    });
  }, [isMapSdkLoaded]);

  const searchLocation = useCallback((keyword) => {
    if (!isMapSdkLoaded || !mapInstanceRef.current || !keyword.trim()) {
      alert('지도가 준비되지 않았거나 검색어가 없습니다.');
      return;
    }

    const ps = new window.kakao.maps.services.Places();
    ps.keywordSearch(keyword.trim(), (data, status) => {
      if (status === window.kakao.maps.services.Status.OK) {
        setSearchResults(data.slice(0, 8));
        const firstResult = data[0];
        const locPosition = new window.kakao.maps.LatLng(firstResult.y, firstResult.x);
        mapInstanceRef.current.setCenter(locPosition);

        if (markerInstanceRef.current) {
          markerInstanceRef.current.setPosition(locPosition);
          markerInstanceRef.current.setMap(mapInstanceRef.current);
        } else {
          markerInstanceRef.current = new window.kakao.maps.Marker({
            map: mapInstanceRef.current,
            position: locPosition,
          });
        }

        setCurrentSelectedLocation({ lat: parseFloat(firstResult.y), lng: parseFloat(firstResult.x) });
        setCurrentLocationName(firstResult.place_name);
      } else if (status === window.kakao.maps.services.Status.ZERO_RESULT) {
        alert('검색 결과가 존재하지 않습니다.');
        setSearchResults([]);
        setCurrentSelectedLocation(null);
        setCurrentLocationName('');
        if (markerInstanceRef.current) markerInstanceRef.current.setMap(null);
      } else {
        alert('위치 검색 중 오류가 발생했습니다.');
      }
    });
  }, [isMapSdkLoaded]);

  const handleSearchResultClick = useCallback((result) => {
    if (!mapInstanceRef.current) return;

    const locPosition = new window.kakao.maps.LatLng(result.y, result.x);
    mapInstanceRef.current.setCenter(locPosition);

    if (markerInstanceRef.current) {
      markerInstanceRef.current.setPosition(locPosition);
      markerInstanceRef.current.setMap(mapInstanceRef.current);
    } else {
      markerInstanceRef.current = new window.kakao.maps.Marker({
        map: mapInstanceRef.current,
        position: locPosition,
      });
    }

    setCurrentSelectedLocation({ lat: parseFloat(result.y), lng: parseFloat(result.x) });
    setCurrentLocationName(result.place_name);
    setSearchResults([]);
  }, []);

  const clearLocation = useCallback(() => {
    setCurrentSelectedLocation(null);
    setCurrentLocationName('');
    setSearchResults([]);

    if (markerInstanceRef.current) markerInstanceRef.current.setMap(null);
    if (mapInstanceRef.current && window.kakao?.maps) {
      mapInstanceRef.current.setCenter(new window.kakao.maps.LatLng(37.566826, 126.9786567));
    }
  }, []);

  return {
    mapRef,
    searchLocation,
    searchLocationSuggestions,
    selectedLocation: currentSelectedLocation,
    locationName: currentLocationName,
    searchResults,
    setSelectedLocation: setCurrentSelectedLocation,
    setLocationName: setCurrentLocationName,
    clearLocation,
    handleSearchResultClick,
    isMapSdkLoaded,
    mapSdkError,
    retryMapSdkLoad: () => setLoadAttempt((attempt) => attempt + 1),
  };
}
