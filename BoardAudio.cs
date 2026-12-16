// SPDX-License-Identifier: MIT
using System;
using System.Linq;
using System.Text;
using System.Diagnostics;
using System.Web.Script.Serialization;
using NAudio.Wave;
using NAudio.CoreAudioApi;

sealed class Frame {
 public double[] wave {get;set;}
 public double hz {get;set;}
 public double level {get;set;}
 public bool test {get;set;}
}
sealed class StreamPCM : IWaveProvider {
 public WaveFormat WaveFormat {get;private set;}
 readonly object gate=new object();
 Frame now=new Frame();
 int preview=-1;
 double phase,last;
 long stamp;
 public StreamPCM(WaveFormat mix){
  if(mix.BitsPerSample!=32) throw new Exception("需要 Windows 共享浮点混音格式");
  WaveFormat=WaveFormat.CreateIeeeFloatWaveFormat(mix.SampleRate,mix.Channels);
 }
 public void Set(Frame f){
  lock(gate){
   now=f;stamp=Stopwatch.GetTimestamp();
   if(f.test)preview=0;
   if(f.level==0)preview=-1;
  }
 }
 public int Read(byte[] buffer,int offset,int count){
  int ch=WaveFormat.Channels,rate=WaveFormat.SampleRate;
  float[] data=new float[count/4];
  lock(gate){
   bool valid=Stopwatch.GetTimestamp()-stamp<Stopwatch.Frequency*0.65;
   for(int i=0;i<data.Length;i+=ch){
    double v=0;
    if(preview>=0){
     double t=preview++/(double)rate, u=t%0.23;
     v=.28*Math.Sin(2*Math.PI*(t<.23?523.25:784)*u)*Math.Min(1,Math.Min(u/.015,Math.Max(0,(.21-u)/.075)));
     if(t>.46)preview=-1;
    } else if(valid && now.wave!=null && now.wave.Length>1 && now.hz>0 && now.hz<=16000){
     int n=now.wave.Length;
     double j=phase*n;int k=(int)j;
     v=now.wave[k]+(j-k)*(now.wave[(k+1)%n]-now.wave[k]);
     phase=(phase+now.hz/rate)%1;
    }
    last+=(Math.Max(-.9,Math.Min(.9,v))*Math.Max(0,Math.Min(1,now.level))-last)*.88;
    if(Math.Abs(last)<1e-8)last=0;
    data[i]=(float)last;
    if(ch>1)data[i+1]=(float)last;
   }
  }
  Buffer.BlockCopy(data,0,buffer,offset,count);
  return count;
 }
}
class BoardAudio {
 static JavaScriptSerializer json=new JavaScriptSerializer();
 static void Emit(object x){Console.WriteLine(json.Serialize(x));}
 static void Main(string[] args){
  Console.OutputEncoding=new UTF8Encoding(false);
  try{
   using(var mm=new MMDeviceEnumerator()){
    if(args.Length==0){
     var all=mm.EnumerateAudioEndPoints(DataFlow.Render,DeviceState.Active);
     string id=null;
     try{id=mm.GetDefaultAudioEndpoint(DataFlow.Render,Role.Multimedia).ID;}catch{}
     Emit(new {system=id,devices=all.Select(d=>new {id=d.ID,name=d.FriendlyName,volume=d.AudioEndpointVolume.MasterVolumeLevelScalar,mute=d.AudioEndpointVolume.Mute}).ToArray()});
     return;
    }
    using(var d=mm.GetDevice(args[0]))
    using(var wo=new WasapiOut(d,AudioClientShareMode.Shared,false,42)){
     var f=d.AudioClient.MixFormat;var src=new StreamPCM(f);
     wo.PlaybackStopped+=(s,e)=>{if(e.Exception!=null)Environment.Exit(2);};
     wo.Init(src);wo.Play();
     Emit(new {actual=d.ID,name=d.FriendlyName,rate=f.SampleRate,channels=f.Channels,pid=Process.GetCurrentProcess().Id});
     string line;
     while((line=Console.ReadLine())!=null)src.Set(json.Deserialize<Frame>(line));
     wo.Stop();
    }
   }
  }catch(Exception e){Emit(new {error=e.Message});Environment.ExitCode=1;}
 }
}