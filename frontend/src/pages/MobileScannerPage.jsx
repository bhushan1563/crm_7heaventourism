import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ScanLine,
  Camera,
  UploadCloud,
  Sparkles,
  UserCheck,
  Building2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  FileText,
  Phone,
  Mail,
  MapPin,
  Calendar,
  ArrowRight,
  Globe
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import scannerService from '../services/scannerService';
import guestService from '../services/guestService';
import supplierService from '../services/supplierService';
import userService from '../services/userService';
import Modal from '../components/Modal';
import { formatDate } from '../utils/dateHelper';
import { SUPPLIER_CATEGORIES } from '../config';
import { getErrorMessage } from '../services/api';
import { prepareScanImage } from '../utils/scanPrep';

export const MobileScannerPage = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState('upload'); // 'upload' | 'camera'
  const [imagePreview, setImagePreview] = useState(null);
  const [isScanning, setIsScanning] = useState(false);
  const [parsedData, setParsedData] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  // a card can carry several numbers and emails: which one fills the forms (the first by default)
  const [pick, setPick] = useState({ email: 0, phone: 0 });
  const [opsUsers, setOpsUsers] = useState([]);

  // Quick Action Modals
  const [isGuestModalOpen, setIsGuestModalOpen] = useState(false);
  const [isSupplierModalOpen, setIsSupplierModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Form states for instant creation
  const [guestFormData, setGuestFormData] = useState({
    guestNames: '',
    email: '',
    contactNumber: '',
    status: 'Under Process',
    sales: user ? `${user.firstName} ${user.lastName}` : 'Sales Agent',
    ops: '',
    destination: '',
    travelDate: '',
    paxCount: 2,
    budget: '',
    notes: ''
  });

  const [supplierFormData, setSupplierFormData] = useState({
    supplierName: '',
    category: 'Domestic',
    contactPerson: '',
    email: '',
    phone: '',
    city: '',
    country: 'India',
    services: '',
    rating: 5,
    active: true
  });

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const fileInputRef = useRef(null);

  // Camera Management
  const startCamera = async () => {
    try {
      setMode('camera');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
        setCameraActive(true);
      }
    } catch (err) {
      showToast('Camera access unavailable or permission denied. Please use file upload.', 'warning');
      setMode('upload');
    }
  };

  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const tracks = videoRef.current.srcObject.getTracks();
      tracks.forEach(track => track.stop());
      videoRef.current.srcObject = null;
      setCameraActive(false);
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg');
    setImagePreview(dataUrl);
    stopCamera();
    processScannedImage(dataUrl, 'camera_capture');
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  // The people who can be given a new inquiry (Ops), for the Guest form. If the list cannot be read, the field is typed instead.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await userService.getUsers();
        if (alive && res?.success) setOpsUsers((res.data || []).filter((u) => u.role === 'Ops' && u.active !== false));
      } catch { /* typed by hand then */ }
    })();
    return () => { alive = false; };
  }, []);

  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      setImagePreview(reader.result);
      processScannedImage(reader.result, 'file_upload');
    };
    reader.readAsDataURL(file);
  };

  // Process and extract structured data via OCR engine
  const processScannedImage = async (dataUrl, source) => {
    try {
      setIsScanning(true);
      setParsedData(null);
      setPick({ email: 0, phone: 0 });

      // enlarged / shrunk to a readable size, grey and with its contrast stretched, before it is uploaded
      const payload = {
        image: await prepareScanImage(dataUrl),
        scanType: source
      };
      // the untouched photo too (when it is not huge): the server reads it as well if the cleaned-up one left something out
      if (dataUrl.length < 2500000) payload.originalImage = dataUrl;

      const res = await scannerService.processScan(payload);
      if (res.success) {
        setParsedData(res.data);
        // say plainly what was and was not found, instead of a cheerful "success" for a half-read card
        showToast(res.message || 'Document scanned.', res.data?.missing?.length ? 'warning' : 'success');
      }
      else {
        showToast(res.message, 'error');
      }
    } catch (err) {
      const errMsg = getErrorMessage(err, 'OCR processing failed');
      showToast(errMsg, 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const emailList = parsedData?.emails?.length ? parsedData.emails : (parsedData?.email ? [parsedData.email] : []);
  const phoneList = parsedData?.phones?.length ? parsedData.phones : ((parsedData?.contactNumber || parsedData?.phone) ? [{ number: parsedData.contactNumber || parsedData.phone, kind: '' }] : []);
  const chosenEmail = emailList[pick.email] || emailList[0] || '';
  const chosenPhone = (phoneList[pick.phone] || phoneList[0] || {}).number || '';

  // Everything else found on the card goes into the notes, so no number or email is lost by choosing one of them.
  const otherContacts = () => {
    const lines = [];
    const otherPhones = phoneList.map((p) => p.number).filter((n) => n && n !== chosenPhone);
    const otherEmails = emailList.filter((e) => e !== chosenEmail);
    if (otherPhones.length) lines.push(`Other numbers: ${otherPhones.join(', ')}`);
    if (otherEmails.length) lines.push(`Other emails: ${otherEmails.join(', ')}`);
    if (parsedData?.website) lines.push(`Website: ${parsedData.website}`);
    if (parsedData?.address) lines.push(`Address: ${parsedData.address}`);
    return lines;
  };

  const handleOpenSendToGuest = () => {
    if (!parsedData) return;
    const defaultOps = opsUsers[0];
    setGuestFormData({
      guestNames: parsedData.guestNames || '',
      email: chosenEmail,
      contactNumber: chosenPhone,
      status: 'Under Process',
      sales: user ? `${user.firstName} ${user.lastName}` : '',
      salesId: user ? user._id : '',
      ops: defaultOps ? `${defaultOps.firstName} ${defaultOps.lastName}` : '',
      opsId: defaultOps ? defaultOps._id : '',
      destination: '',
      travelDate: '',
      paxCount: 2,
      budget: '',
      notes: [`Imported via Mobile Scanner OCR${parsedData.companyName ? `: ${parsedData.companyName}` : ''}${parsedData.designation ? ` (${parsedData.designation})` : ''}`, ...otherContacts()].join('\n')
    });
    setIsGuestModalOpen(true);
  };

  const handleOpenSendToSupplier = () => {
    if (!parsedData) return;
    setSupplierFormData({
      supplierName: parsedData.companyName || '',
      category: parsedData.country && parsedData.country !== 'India' ? 'International' : 'Domestic',
      contactPerson: parsedData.contactPerson || parsedData.guestNames || '',
      email: chosenEmail,
      phone: chosenPhone,
      city: parsedData.city || '',
      country: parsedData.country || 'India',
      services: "",
      rating: 5,
      active: true
    });
    setIsSupplierModalOpen(true);
  };

  const handleGuestSubmit = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await guestService.createGuest(guestFormData);
      if (res.success) {
        confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
        showToast(`Inquiry ${res.data.srNo} registered directly in Guest List!`, 'success');
        setIsGuestModalOpen(false);
        navigate('/guests');
      }
      else {
        showToast(res.message, 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error creating guest'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSupplierSubmit = async (e) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      const res = await supplierService.createSupplier(supplierFormData);
      if (res.success) {
        showToast(`Supplier "${res.data.supplierName}" added to Supplier List!`, 'success');
        setIsSupplierModalOpen(false);
        navigate('/suppliers');
      }
      else {
        showToast(res.message, 'error');
      }
    } catch (err) {
      showToast(getErrorMessage(err, 'Error creating supplier'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header */}
      <div className="page-header animate-fade-in" style={{ position: 'relative', zIndex: 20 }}>
        <div className="page-header-text">
          <div className="page-title-row">
            <h2 className="page-title">Mobile Document &amp; Card Scanner</h2>
            <span className="count-chip" style={{ background: 'var(--bg-EFF8FF)', color: 'var(--fg-175CD3)', borderColor: 'var(--bd-B2DDFF)' }}>OCR engine</span>
          </div>
          <p className="page-subtitle">Scan a visiting card or document and turn it into a guest or supplier record.</p>
        </div>

        {/* Mode Switcher */}

        <div className="page-actions">
          <button
            onClick={() => {
              stopCamera();
              setMode('upload');
            }}
            className={`btn btn-sm ${mode === 'upload' ? 'btn-primary' : 'btn-outline'}`}
          >
            <UploadCloud size={15} />
            <span>Upload Image</span>
          </button>
          <button
            onClick={startCamera}
            className={`btn btn-sm ${mode === 'camera' ? 'btn-primary' : 'btn-outline'}`}
          >
            <Camera size={15} />
            <span>Live Camera</span>
          </button>
        </div>
      </div>

      {/* Main Scanner Workspace Grid */}
      <div className="rs-two-col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }}>
        {/* Left Box: Capture / Upload Viewport */}
        <div
          className="glass-panel"
          style={{
            padding: '24px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '380px',
            position: 'relative',
            overflow: 'hidden'
          }}
        >
          {isScanning && <div className="scanner-laser" />}

          {mode === 'camera' ? (
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '14px' }}>
              <div
                style={{
                  width: '100%',
                  height: '280px',
                  borderRadius: '12px',
                  overflow: 'hidden',
                  background: '#0F172A',
                  position: 'relative'
                }}
              >
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                <div
                  style={{
                    position: 'absolute',
                    inset: '20px',
                    border: '2px dashed #2563EB',
                    borderRadius: '10px',
                    pointerEvents: 'none'
                  }}
                />
              </div>

              <button onClick={capturePhoto} className="btn btn-primary" style={{ padding: '10px 24px' }}>
                <Camera size={17} />
                <span>Snap & Scan Document</span>
              </button>
            </div>
          ) : (
            <div
              style={{
                width: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '20px',
                border: '2px dashed #2563EB',
                borderRadius: '14px',
                background: 'var(--bg-F8FAFC)',
                cursor: 'pointer'
              }}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleFileUpload}
              />

              {imagePreview ? (
                <div style={{ textAlign: 'center', width: '100%' }}>
                  <img
                    src={imagePreview}
                    alt="Scan Preview"
                    style={{
                      maxHeight: '220px',
                      maxWidth: '100%',
                      borderRadius: '10px',
                      boxShadow: '0 10px 25px rgba(0,0,0,0.1)',
                      marginBottom: '12px'
                    }}
                  />
                  <div style={{ fontSize: '0.8rem', color: 'var(--fg-64748B)' }}>
                    Click to choose a different image
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center' }}>
                  <div
                    style={{
                      width: '60px',
                      height: '60px',
                      borderRadius: '50%',
                      background: 'var(--bg-EFF6FF)',
                      color: 'var(--fg-2563EB)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      margin: '0 auto 16px auto'
                    }}
                  >
                    <UploadCloud size={28} />
                  </div>
                  <h4 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--fg-0F172A)', marginBottom: '4px', fontFamily: 'var(--font-headline)' }}>
                    Upload Visiting Card or Document
                  </h4>
                  <p style={{ fontSize: '0.775rem', color: 'var(--fg-64748B)', maxWidth: '300px' }}>
                    Drag and drop or browse JPEG/PNG image files. Card OCR will extract entities automatically.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Box: Parsed Structured Data & Action Panel */}
        <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--fg-0F172A)', display: 'flex', alignItems: 'center', gap: '8px', fontFamily: 'var(--font-headline)' }}>
                <Sparkles size={16} color="#26C6DA" />
                <span>Extracted Entities & Metadata</span>
              </h3>
              {parsedData && (
                <span style={{ fontSize: '0.75rem', color: 'var(--fg-16A34A)', fontWeight: 700, background: 'var(--bg-DCFCE7)', padding: '2px 8px', borderRadius: '9999px' }}>
                  ✓ Parsing Complete
                </span>
              )}
            </div>

            {isScanning ? (
              <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--fg-64748B)' }}>
                <RefreshCw size={28} className="animate-spin" style={{ margin: '0 auto 12px auto', color: 'var(--fg-2563EB)' }} />
                <div style={{ fontWeight: 700, color: 'var(--fg-0F172A)' }}>Scanning card content...</div>
                <div style={{ fontSize: '0.775rem', marginTop: '4px' }}>Detecting guest names, emails, phone numbers</div>
              </div>
            ) : parsedData ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {parsedData.missing?.length > 0 && (
                  <div role="status" style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-FEF3C7)', color: 'var(--fg-D97706)', fontSize: '0.8rem', fontWeight: 600, display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                    <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      Not found on this card: {parsedData.missing.map((m) => ({ name: 'name', company: 'company', email: 'email address', phone: 'phone number' }[m])).join(', ')}.
                      Try a clearer, brighter photo, or fill it in yourself in the next step.
                    </span>
                  </div>
                )}

                <div style={{ padding: '12px 14px', borderRadius: '10px', background: 'var(--bg-F8FAFC)', border: '1px solid var(--bd-E2E8F0)' }}>
                  <div style={{ fontSize: '0.725rem', color: 'var(--fg-64748B)', textTransform: 'uppercase', fontWeight: 600 }}>Extracted Name</div>
                  <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--fg-0F172A)', marginTop: '2px' }}>
                    {parsedData.guestNames || <span style={{ fontWeight: 500, color: 'var(--fg-94A3B8)' }}>Not found</span>}
                  </div>
                  {parsedData.designation && <div style={{ fontSize: '0.8rem', color: 'var(--fg-64748B)', marginTop: '2px' }}>{parsedData.designation}</div>}
                </div>

                <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-F8FAFC)', border: '1px solid var(--bd-E2E8F0)' }}>
                  <div style={{ fontSize: '0.725rem', color: 'var(--fg-64748B)', textTransform: 'uppercase', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Phone size={12} /> Phone numbers ({phoneList.length})
                  </div>
                  {phoneList.length === 0 ? (
                    <div style={{ fontSize: '0.85rem', color: 'var(--fg-94A3B8)', marginTop: '4px' }}>None detected</div>
                  ) : (
                    <div role="radiogroup" aria-label="Main phone number" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                      {phoneList.map((p, i) => (
                        <button
                          key={`${p.number}-${i}`}
                          type="button"
                          role="radio"
                          aria-checked={i === (pick.phone < phoneList.length ? pick.phone : 0)}
                          onClick={() => setPick((c) => ({ ...c, phone: i }))}
                          className={`scan-chip${i === (pick.phone < phoneList.length ? pick.phone : 0) ? ' is-main' : ''}`}
                        >
                          {p.number}{p.kind ? <small>{{ mobile: 'Mobile', landline: 'Office', whatsapp: 'WhatsApp', tollfree: 'Toll-free', international: '' }[p.kind] || ''}</small> : null}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-F8FAFC)', border: '1px solid var(--bd-E2E8F0)' }}>
                  <div style={{ fontSize: '0.725rem', color: 'var(--fg-64748B)', textTransform: 'uppercase', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <Mail size={12} /> Email addresses ({emailList.length})
                  </div>
                  {emailList.length === 0 ? (
                    <div style={{ fontSize: '0.85rem', color: 'var(--fg-94A3B8)', marginTop: '4px' }}>None detected</div>
                  ) : (
                    <div role="radiogroup" aria-label="Main email address" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                      {emailList.map((e, i) => (
                        <button
                          key={e}
                          type="button"
                          role="radio"
                          aria-checked={i === (pick.email < emailList.length ? pick.email : 0)}
                          onClick={() => setPick((c) => ({ ...c, email: i }))}
                          className={`scan-chip${i === (pick.email < emailList.length ? pick.email : 0) ? ' is-main' : ''}`}
                        >
                          {e}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-F8FAFC)', border: '1px solid var(--bd-E2E8F0)' }}>
                  <div style={{ fontSize: '0.725rem', color: 'var(--fg-64748B)', textTransform: 'uppercase', fontWeight: 600 }}>Company / Organization</div>
                  <div style={{ fontSize: '0.9rem', color: 'var(--fg-334155)', marginTop: '2px', fontWeight: 600 }}>
                    {parsedData.companyName || <span style={{ fontWeight: 500, color: 'var(--fg-94A3B8)' }}>Not found</span>}
                    {parsedData.guessed?.includes('company') && <span style={{ fontWeight: 500, fontSize: '0.75rem', color: 'var(--fg-64748B)' }}> (guessed from the email address - please check)</span>}
                  </div>
                  {(parsedData.website || parsedData.city || parsedData.country || parsedData.address) && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--fg-64748B)', marginTop: '6px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      {parsedData.website && <span style={{ display: 'flex', gap: '6px', alignItems: 'center' }}><Globe size={12} /> {parsedData.website}</span>}
                      {(parsedData.city || parsedData.country) && <span style={{ display: 'flex', gap: '6px', alignItems: 'center' }}><MapPin size={12} /> {[parsedData.city, parsedData.country].filter(Boolean).join(', ')}</span>}
                      {parsedData.address && <span style={{ paddingLeft: '18px' }}>{parsedData.address}</span>}
                    </div>
                  )}
                </div>

                {parsedData.rawText && (
                  <details style={{ padding: '10px 12px', borderRadius: '10px', background: 'var(--bg-F8FAFC)', border: '1px solid var(--bd-E2E8F0)' }}>
                    <summary style={{ fontSize: '0.725rem', color: 'var(--fg-64748B)', textTransform: 'uppercase', fontWeight: 600, cursor: 'pointer' }}>Raw OCR text detected</summary>
                    <pre style={{ fontSize: '0.75rem', color: 'var(--fg-334155)', whiteSpace: 'pre-wrap', fontFamily: 'monospace', maxHeight: '120px', overflowY: 'auto', margin: '6px 0 0' }}>
                      {parsedData.rawText}
                    </pre>
                  </details>
                )}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--fg-94A3B8)' }}>
                <ScanLine size={32} style={{ margin: '0 auto 12px auto', opacity: 0.4 }} />
                <div style={{ fontSize: '0.9rem' }}>No scanned document active</div>
                <div style={{ fontSize: '0.775rem', marginTop: '4px' }}>Capture a card on the left or choose a sample to parse.</div>
              </div>
            )}
          </div>

          {/* Action Buttons to Update App */}
          {parsedData && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginTop: '20px', borderTop: '1px solid var(--bd-E2E8F0)', paddingTop: '16px' }}>
              <button
                onClick={handleOpenSendToGuest}
                className="btn btn-primary"
                style={{ fontSize: '0.825rem' }}
              >
                <UserCheck size={16} />
                <span>Add to Guest List</span>
              </button>

              <button
                onClick={handleOpenSendToSupplier}
                className="btn btn-secondary"
                style={{ fontSize: '0.825rem' }}
              >
                <Building2 size={16} />
                <span>Add to Supplier List</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Guest Confirmation Modal */}
      <Modal
        isOpen={isGuestModalOpen}
        onClose={() => setIsGuestModalOpen(false)}
        title="Confirm Scanned Guest Inquiry"
      >
        <form onSubmit={handleGuestSubmit}>
          <div className="form-group">
            <label className="form-label">Guest Names *</label>
            <input
              type="text"
              className="form-input"
              value={guestFormData.guestNames}
              onChange={(e) => setGuestFormData({ ...guestFormData, guestNames: e.target.value })}
              required
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
            <div className="form-group">
              <label className="form-label" htmlFor="scan-destination">Destination *</label>
              <input
                id="scan-destination"
                type="text"
                className="form-input"
                placeholder="Where do they want to go?"
                value={guestFormData.destination}
                onChange={(e) => setGuestFormData({ ...guestFormData, destination: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="scan-travel-date">Travel Date *</label>
              <input
                id="scan-travel-date"
                type="date"
                className="form-input"
                value={guestFormData.travelDate}
                onChange={(e) => setGuestFormData({ ...guestFormData, travelDate: e.target.value })}
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="scan-ops">Ops (who handles it) *</label>
            {opsUsers.length > 0 ? (
              <select
                id="scan-ops"
                className="form-select"
                value={guestFormData.opsId}
                onChange={(e) => {
                  const u = opsUsers.find((x) => x._id === e.target.value);
                  setGuestFormData({ ...guestFormData, opsId: e.target.value, ops: u ? `${u.firstName} ${u.lastName}` : '' });
                }}
                required
              >
                {opsUsers.map((u) => <option key={u._id} value={u._id}>{u.firstName} {u.lastName}</option>)}
              </select>
            ) : (
              <input
                id="scan-ops"
                type="text"
                className="form-input"
                placeholder="Name of the Ops person"
                value={guestFormData.ops}
                onChange={(e) => setGuestFormData({ ...guestFormData, ops: e.target.value, opsId: '' })}
                required
              />
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
            <div className="form-group">
              <label className="form-label">Contact Number *</label>
              <input
                type="text"
                className="form-input"
                value={guestFormData.contactNumber}
                onChange={(e) => setGuestFormData({ ...guestFormData, contactNumber: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Email Address</label>
              <input
                type="email"
                className="form-input"
                value={guestFormData.email}
                onChange={(e) => setGuestFormData({ ...guestFormData, email: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
            <button
              type="button"
              onClick={() => setIsGuestModalOpen(false)}
              className="btn btn-outline"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-gold"
              disabled={submitting}
            >
              {submitting ? 'Saving...' : 'Confirm & Save to Guest List'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Supplier Confirmation Modal */}
      <Modal
        isOpen={isSupplierModalOpen}
        onClose={() => setIsSupplierModalOpen(false)}
        title="Confirm Scanned Supplier"
      >
        <form onSubmit={handleSupplierSubmit}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: '14px' }}>
            <div className="form-group">
              <label className="form-label">Supplier Name *</label>
              <input
                type="text"
                className="form-input"
                value={supplierFormData.supplierName}
                onChange={(e) => setSupplierFormData({ ...supplierFormData, supplierName: e.target.value })}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label">Category *</label>
              <select
                className="form-select"
                value={supplierFormData.category}
                onChange={(e) => setSupplierFormData({ ...supplierFormData, category: e.target.value })}
              >
                {SUPPLIER_CATEGORIES.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' }}>
            <div className="form-group">
              <label className="form-label">Contact Person *</label>
              <input
                type="text"
                className="form-input"
                value={supplierFormData.contactPerson}
                onChange={(e) => setSupplierFormData({ ...supplierFormData, contactPerson: e.target.value })}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label">Phone Number *</label>
              <input
                type="text"
                className="form-input"
                value={supplierFormData.phone}
                onChange={(e) => setSupplierFormData({ ...supplierFormData, phone: e.target.value })}
                required
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '16px' }}>
            <button
              type="button"
              onClick={() => setIsSupplierModalOpen(false)}
              className="btn btn-outline"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-gold"
              disabled={submitting}
            >
              {submitting ? 'Saving...' : 'Confirm & Save to Supplier List'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default MobileScannerPage;
