# Soft, upbeat music bed: warm chords + plucked arpeggio + light kick. 100 BPM.
import numpy as np, sys
import wave
SR=44100; dur=float(sys.argv[2]); out=sys.argv[1]
n=int(SR*dur); t=np.arange(n)/SR; y=np.zeros(n)
bpm=100; beat=60/bpm
def note(m): return 440*2**((m-69)/12)
prog=[[57,60,64],[53,57,60],[48,52,55],[55,59,62]]  # Am F C G
bar=4*beat
for k in range(int(dur/bar)+1):
    ch=prog[k%4]; s=int(k*bar*SR); e=min(n,int((k+1)*bar*SR))
    if s>=n: break
    tt=np.arange(e-s)/SR; env=np.minimum(1,tt/0.4)*np.minimum(1,(bar-tt)/0.3)
    for m in ch:
        f=note(m); y[s:e]+=0.05*env*(np.sin(2*np.pi*f*tt)+0.3*np.sin(2*np.pi*2*f*tt))
    for j in range(8):  # eighth-note pluck
        ps=s+int(j*beat/2*SR); pe=min(n,ps+int(0.5*SR))
        if ps>=n: break
        m=ch[[0,1,2,1,2,0,1,2][j]]+12; tt2=np.arange(pe-ps)/SR
        y[ps:pe]+=0.06*np.exp(-tt2*7)*np.sin(2*np.pi*note(m)*tt2)
    for j in range(4):  # soft kick
        ps=s+int(j*beat*SR); pe=min(n,ps+int(0.18*SR))
        if ps>=n: break
        tt3=np.arange(pe-ps)/SR
        y[ps:pe]+=0.18*np.exp(-tt3*25)*np.sin(2*np.pi*(55+60*np.exp(-tt3*40))*tt3)
fade=int(1.5*SR); y[-fade:]*=np.linspace(1,0,fade); y[:int(0.3*SR)]*=np.linspace(0,1,int(0.3*SR))
y=y/np.max(np.abs(y))*0.9
d=(np.stack([y,y],1)*32767).astype(np.int16)
w=wave.open(out,"wb");w.setnchannels(2);w.setsampwidth(2);w.setframerate(SR);w.writeframes(d.tobytes());w.close()
