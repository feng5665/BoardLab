// SPDX-License-Identifier: GPL-2.0-only
// STM32F103x8/xB subset. Peripheral transactions scheduled on HSI clock.
#include <unicorn/unicorn.h>
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
typedef uint32_t U;
typedef uint64_t T;
typedef unsigned char B;
#define ROM 0x08000000
#define RAM 0x20000000
static U capacity=65536;
#define END (ROM+capacity-4)
#define BIT(i) (1u<<(i))
static uc_engine *m;
static U flash[32768],apb[0x24000/4],core[1024],pb,links,run,tft,irq,waiting,reset,failed,step,ret,pend,lowSP;
static T cycles,target,due,busy,bytes,pixels,irqs,lastTx;
static U mem[320*240],rev,on,sleeping,mad,fmt,x0,x1,y0,y1,x,y,cmd,np,hi,st,dc,cs,light,mode;
static B param[16];
static char uart[513];static U nu;
typedef struct{T t; U b,dc,cs,div,mode,mask;} Byte;
static Byte ring[4096];static U wp;
#define REG(a) apb[(a)/4]
#define A REG(0x1080c)
#define BOUT REG(0x10c0c)
#define RCC REG(0x21018)
#define SPI REG(0x13000)
#define CTRL core[4]
#define LOAD core[5]
static U readreg(int k){U v=0;uc_reg_read(m,k,&v);return v;}
static void setreg(int k,U v){uc_reg_write(m,k,&v);}
static void clearLCD(void){
 on=mad=fmt=cmd=st=np=x0=y0=0;sleeping=1;x1=239;y1=319;rev++;
}
static U control;
static U active(U role){return !!(A & BIT((control>>(role*4))&15));}
static void pins(void){
 cs=!(links&16)||active(0);dc=(links&32)&&active(1);
 U r=!tft||!(links&64)||!active(2);
 if(r&&!reset)clearLCD();reset=r;
 U l=(links&128)&&active(3)&&!reset&&on&&!sleeping;
 if(l!=light){light=l;rev++;}
 if(cs)st=0;
}
static void receive(U b){
 if(!dc){
  cmd=b;np=0;hi=0;
  switch(b){
   case 1:clearLCD();break;case 16:sleeping=1;break;case 17:sleeping=0;break;
   case 40:on=0;break;case 41:on=1;break;case 44:x=x0;y=y0;break;
  }pins();return;
 }
 if(cmd==44||cmd==60){
  if((fmt&7)!=5)return;
  if(!hi){hi=256+b;return;}
  U c=((hi&255)<<8)|b;hi=0;
  U u=mad&32?y:x,v=mad&32?x:y;
  if(mad&64)u=239-u;if(mad&128)v=319-v;
  if(mad&8)c=((c&31)<<11)|(c&2016)|(c>>11);
  if(u<240&&v<320){mem[v*240+u]=c;rev++;pixels++;}
  if(++x>x1){x=x0;if(++y>y1)y=y0;}return;
 }
 if(np>=16)return;param[np++]=b;
 if(np==1){if(cmd==54)mad=b;if(cmd==58)fmt=b;}
 if(np==4&&(cmd==42||cmd==43)){
  U a=param[0]*256+param[1],e=param[2]*256+param[3];
  if(cmd==42){x0=a;x1=e;}else{y0=a;y1=e;}
 }
}
static U shift;
static void spi(U b){
 if(!(RCC&BIT(12))||!(SPI&64)||!(SPI&4))return;
 U div=2<<((SPI>>3)&7);mode=SPI&3;
 U pa=REG(0x10800),okclk=(pa>>22&3)==2&&(pa>>20&3),okdin=(pa>>30&3)==2&&(pa>>28&3);
 U mask=links&~((okclk?0:8)|(okdin?0:4));
 if(cycles<busy)cycles=busy;
 ring[wp++&4095]=(Byte){cycles,b,dc,cs,div,mode,mask};bytes++;
 busy=cycles+div*8;
 if(cs||reset||!(mask&8))return;
 // Eight shift cycles. ILI9341 samples DIN on each physical rising edge.
 U clk=mode>>1;
 for(int i=0;i<8;i++){
  U bit=(mask&4)?((b>>((SPI&128)?i:7-i))&1):0;
  for(int j=0;j<2;j++){
   clk^=1; if(clk){
    shift=((shift<<1)|((mode==1||mode==2)?0:bit))&255;
    if(++st==8){receive(shift);st=0;}
   }
  }
 }
}
static U gpioClock(U port){return BIT(2+(port-0x10800)/1024);}
static U outputs(U port){
 U mask=0;
 if(RCC&gpioClock(port))for(U k=0;k<16;k++)
  if((REG(port+4*(k/8))>>(4*(k%8)))&3)mask|=BIT(k);
 return mask;
}
static T rd(uc_engine*e,T addr,unsigned size,void*ctx){
 U a=(U)addr;
 if(ctx){
  if(a==24)return cycles<due?(due-cycles-1)&0xffffff:0;
  U v=core[a/4];if(a==16)CTRL&=65535;return v;
 }
 if(a==0x13008)return cycles<busy?128:3;
 if(a==0x13800)return 0xc0;
 if(a==0x21000)return REG(a)|3;
 if(a>=0x10800&&a<0x11c00&&(a&1023)==8){
  U port=a-8,val=0;
  if(!(RCC&gpioClock(port)))return 0;
  for(U k=0;k<16;k++){
   U type=REG(port+4*(k/8))>>(4*(k%8))&15;
   U level=type&3?REG(port+12):type==8?REG(port+12):0;
   if(port==0x10c00&&!(type&3))level&=~pb;
   val|=level&BIT(k);
  }return val;
 }
 return REG(a);
}
static void wr(uc_engine*e,T addr,unsigned size,T value,void*ctx){
 U a=(U)addr,v=(U)value;
 if(ctx){
  core[a/4]=v;
  if(a==16||a==24)due=cycles+((LOAD&0xffffff)+1)*((CTRL&4)?1:8);
  return;
 }
 if(a>=0x10800&&a<0x11c00){
  U base=a&~1023;
  if(!(RCC&gpioClock(base)))return;
  if(a-base==16)REG(base+12)=(REG(base+12)|(v&65535))&~(v>>16);
  else if(a-base==20)REG(base+12)&=~v;
  else REG(a)=v;
  if(base==0x10800)pins();return;
 }
 REG(a)=v;
 if(a==0x1300c)spi(v&255);
 if(a==0x13804&&(RCC&BIT(14))&&(REG(0x1380c)&0x2008)==0x2008){
  if(nu>=512){memmove(uart,uart+256,256);nu=256;}
  uart[nu++]=(v==10||v>=32&&v<127)?v:32;uart[nu]=0;lastTx=cycles;
 }
}
static int ids[]={UC_ARM_REG_R0,UC_ARM_REG_R1,UC_ARM_REG_R2,UC_ARM_REG_R3,UC_ARM_REG_R12,UC_ARM_REG_LR,UC_ARM_REG_PC,UC_ARM_REG_XPSR};
static void exception(int back){
 U sp=readreg(UC_ARM_REG_SP),frame[8];
 if(!back){
  for(int i=0;i<8;i++)frame[i]=readreg(ids[i]);
  sp-=32;if(uc_mem_write(m,sp,frame,32)){failed=1;return;}
  setreg(UC_ARM_REG_SP,sp);setreg(UC_ARM_REG_LR,END|1);setreg(UC_ARM_REG_PC,flash[15]);
  setreg(UC_ARM_REG_IPSR,15);irq=1;irqs++;pend=0;
 }else{
  if(uc_mem_read(m,sp,frame,32)){failed=1;return;}
  for(int i=0;i<8;i++)setreg(ids[i],frame[i]);
  setreg(UC_ARM_REG_SP,sp+32);irq=0;ret=0;
 }
 cycles+=12;
}
static U count;
static void hook(uc_engine *e,T addr,U size,void *data){
 if(addr==END&&irq){ret=1;uc_emu_stop(e);return;}
 if((CTRL&1)&&cycles>=due){
  CTRL|=65536;due+=((LOAD&0xffffff)+1)*((CTRL&4)?1:8);if(CTRL&2)pend=1;
 }
 if((pend&&!irq&&!readreg(UC_ARM_REG_PRIMASK))||cycles>=target||step&&count){uc_emu_stop(e);return;}
 if(addr<ROM||addr>=ROM+capacity){failed=1;uc_emu_stop(e);return;}
 U op=((uint16_t*)flash)[(addr-ROM)/2];
 if(!(count++&31)){U sp=readreg(UC_ARM_REG_SP);if(sp<lowSP)lowSP=sp;}
 cycles+=1+((op&0xe000)==0x6000||(op&0xf000)==0xd000);
 if(op==0xbf30){waiting=1;uc_emu_stop(e);}
}
static int start(char *path){
 if(m)uc_close(m);
 memset(apb,0,sizeof apb);memset(core,0,sizeof core);
 cycles=busy=irqs=bytes=pixels=wp=irq=ret=pend=waiting=nu=failed=0;uart[0]=0;lowSP=RAM+20480;
 FILE *f=fopen(path,"rb");if(!f)return 1;
 memset(flash,255,sizeof flash);size_t len=fread(flash,1,capacity,f);
 int invalid=len<8||fgetc(f)!=EOF||ferror(f);fclose(f);if(invalid)return 1;
 if(uc_open(UC_ARCH_ARM,UC_MODE_THUMB|UC_MODE_MCLASS,&m))return 2;
 uc_ctl_set_cpu_model(m,UC_CPU_ARM_CORTEX_M3);
 uc_mem_map(m,ROM,capacity,7);uc_mem_map(m,RAM,20480,3);
 uc_mem_write(m,ROM,flash,capacity);uc_mem_protect(m,ROM,capacity,5);
 U check[32768];uc_mem_read(m,ROM,check,len);if(memcmp(check,flash,len))return 3;
 uc_mmio_map(m,0x40000000,sizeof apb,rd,NULL,wr,NULL);
 uc_mmio_map(m,0xe000e000,4096,rd,(void*)1,wr,(void*)1);
 uc_hook h;uc_hook_add(m,&h,UC_HOOK_CODE,hook,NULL,1,0);
 setreg(UC_ARM_REG_SP,flash[0]);setreg(UC_ARM_REG_PC,flash[1]);setreg(UC_ARM_REG_XPSR,0x1000000);
 clearLCD();return 0;
}
static void advance(U clocks){
 target=cycles+clocks;count=0;
 while(cycles<target&&!failed&&(!step||!count)){
  if(waiting){
   if(!(CTRL&1)||target<due){cycles=target;break;}
   if(cycles<due)cycles=due;waiting=0;
  }
  U pc=readreg(UC_ARM_REG_PC);
  int err=uc_emu_start(m,pc|1,0,0,0);
  if(err){failed=err;break;}
  if(waiting)setreg(UC_ARM_REG_PC,readreg(UC_ARM_REG_PC)+2);
  if(ret)exception(1);
  else if(pend&&!irq&&!readreg(UC_ARM_REG_PRIMASK))exception(0);
 }
}
int main(int argc,char**argv){
 if(argc==3&&!strcmp(argv[2],"128"))capacity=131072;
 else if(argc!=2)return 1;
 if(start(argv[1]))return 1;
 char line[200];U prior=~0u,was=0,trace;
 while(fgets(line,sizeof line,stdin)){
  U clocks,reboot;
  if(sscanf(line,"%u %u %u %u %u %u %u %u %u",&clocks,&pb,&links,&run,&tft,&step,&reboot,&trace,&control)!=9)break;
  if(reboot||(!run&&was)){if(start(argv[1]))return 3;}
  was=run;pins();if(run)advance(step?100000:clocks);pins();
  printf("{\"pcOut\":%u,\"outA\":%u,\"outB\":%u,\"outC\":%u,",REG(0x1100c),outputs(0x10800),outputs(0x10c00),outputs(0x11000));
  printf("\"pd\":%u,\"pe\":%u,\"outD\":%u,\"outE\":%u,",REG(0x1140c),REG(0x1180c),outputs(0x11400),outputs(0x11800));
  printf("\"cycles\":%llu,\"bytes\":%llu,\"pixels\":%llu,\"irq\":%llu,\"light\":%u,\"error\":%u,\"pa\":%u,\"pb\":%u,\"idr\":%u,\"rcc\":%u,\"spLow\":%u,\"regs\":[",cycles,bytes,pixels,irqs,light,failed,A,BOUT,(U)rd(m,0x10c08,4,NULL),RCC,lowSP);
  for(int j=0;j<16;j++)printf("%s%u",j?",":"",readreg(j<13?UC_ARM_REG_R0+j:j==13?UC_ARM_REG_SP:j==14?UC_ARM_REG_LR:UC_ARM_REG_PC));
  printf("],\"uart\":\"");for(U j=0;j<nu;j++)printf("%02x",uart[j]);
  printf("\",\"trace\":[");U l=trace>4096?4096:trace,l0=wp>l?wp-l:0;
  for(U j=l0;j<wp;j++){Byte r=ring[j&4095];printf("%s[%llu,%u,%u,%u,%u,%u,%u]",j==l0?"":",",r.t,r.b,r.dc,r.cs,r.div,r.mode,r.mask);}
  printf("],\"screen\":\"");
  if(prior!=rev||trace==4096){
   static char s[307201],hex[]="0123456789abcdef";
   for(int j=0;j<76800;j++)for(int k=0;k<4;k++)s[j*4+k]=hex[(mem[j]>>(12-k*4))&15];
   fputs(s,stdout);prior=rev;
  }
  puts("\"}");fflush(stdout);
 }
 return 0;
}
