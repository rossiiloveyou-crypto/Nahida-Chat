exec(open('scripts/phone/diagnose-feature-a09-fixed.py',encoding='utf8').read().split('rows=[]')[0]+'rows=[]')
for theme,route in [('light','models'),('dark','stories'),('dark','memory'),('dark','chat')]:
 x=np.array(Image.open(base/('before-'+theme+'-'+route+'.png')).convert('RGBA'));y=np.array(Image.open(base/('after-'+theme+'-'+route+'.png')).convert('RGBA'));yy,xx=np.where(np.any(x!=y,axis=2));print(theme,route,[int(xx.min()),int(yy.min()),int(xx.max()+1),int(yy.max()+1)])
